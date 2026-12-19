import SwiftUI

/// The Uschi look shared by the iOS app and the macOS menu bar, in step
/// with the web frontend (frontend/src/theme.ts, AppLayout): the blue
/// scale from the app icon, the LED face logo and the gradient wordmark.
/// Platform-neutral SwiftUI only, so both targets compile it.
enum UschiBrand {
    /// Mantine `uschi` scale of the web theme, shade 0 (light) to 9 (dark):
    /// #36A9E8 is shade 5 (the AccentColor), #075078 the display header.
    static let blue3 = Color(red: 0x64 / 255, green: 0xBC / 255, blue: 0xED / 255)
    static let blue5 = Color(red: 0x36 / 255, green: 0xA9 / 255, blue: 0xE8 / 255)
    static let blue6 = Color(red: 0x1F / 255, green: 0x93 / 255, blue: 0xD2 / 255)
    static let blue7 = Color(red: 0x16 / 255, green: 0x79 / 255, blue: 0xB0 / 255)
    static let blue9 = Color(red: 0x07 / 255, green: 0x50 / 255, blue: 0x78 / 255)

    /// The wordmark gradient of the web header (uschi.3 -> uschi.7).
    static let wordmarkGradient = LinearGradient(
        colors: [blue3, blue7],
        startPoint: .leading,
        endPoint: .trailing
    )

    /// Fill of a module button: the solid web button, given a little
    /// depth from shade 5 at the top to shade 6 at the bottom.
    static let buttonGradient = LinearGradient(
        colors: [blue5, blue6],
        startPoint: .top,
        endPoint: .bottom
    )

    /// "Aus" stands apart in red, like the web's red off button.
    static let offRed = Color(red: 0xFA / 255, green: 0x52 / 255, blue: 0x52 / 255)
}

/// The LED face of the app icon and web logo (frontend/src/logo.svg),
/// drawn as glowing blue dots on a 14 x 12 grid. Purely decorative.
struct UschiLogo: View {
    var size: CGFloat = 32

    /// `#` lights a dot; rows top to bottom, read off logo.svg.
    private static let rows = [
        ".############.",
        "##############",
        "##############",
        "####.####.####",
        "####.####.####",
        "##############",
        "###.######.###",
        "####......####",
        "##############",
        ".############.",
        "..##..........",
        "..#...........",
    ]

    var body: some View {
        Canvas { context, canvasSize in
            let columns = CGFloat(Self.rows[0].count)
            let pitch = canvasSize.width / columns
            let radius = pitch * 0.38
            // vertically centered: 12 rows in a square of 14 columns
            let top = (canvasSize.height - pitch * CGFloat(Self.rows.count)) / 2
            let dot = GraphicsContext.Shading.radialGradient(
                Gradient(colors: [
                    Color(red: 0xA8 / 255, green: 0xDE / 255, blue: 1),
                    UschiBrand.blue5,
                    Color(red: 0x1E / 255, green: 0x8B / 255, blue: 0xCB / 255),
                ]),
                center: CGPoint(x: canvasSize.width * 0.45, y: canvasSize.height * 0.4),
                startRadius: 0,
                endRadius: canvasSize.width * 0.6
            )
            var path = Path()
            for (row, line) in Self.rows.enumerated() {
                for (column, char) in line.enumerated() where char == "#" {
                    let center = CGPoint(
                        x: (CGFloat(column) + 0.5) * pitch,
                        y: top + (CGFloat(row) + 0.5) * pitch
                    )
                    path.addEllipse(in: CGRect(
                        x: center.x - radius, y: center.y - radius,
                        width: radius * 2, height: radius * 2
                    ))
                }
            }
            // the glow of the SVG's blur filter, then the crisp dots
            context.drawLayer { glow in
                glow.addFilter(.blur(radius: pitch * 0.35))
                glow.fill(path, with: dot)
            }
            context.fill(path, with: dot)
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

/// Logo plus "Uschi" in heavy type with the blue gradient, as in the
/// header of the web frontend. With `listening` the dot sits between
/// them: green while "Hey Uschi" works, red while it does not (#2).
struct UschiWordmark: View {
    var logoSize: CGFloat = 32
    var font: Font = .title2
    var listening: Bool?

    var body: some View {
        HStack(spacing: 8) {
            UschiLogo(size: logoSize)
            if let listening {
                Circle()
                    .fill(listening ? Color.green : Color.red)
                    .frame(width: 10, height: 10)
            }
            Text("Uschi")
                .font(font.weight(.black))
                .foregroundStyle(UschiBrand.wordmarkGradient)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Uschi")
        .accessibilityValue(listening.map { $0 ? "hört auf „Hey Uschi“" : "hört nicht zu" } ?? "")
        .accessibilityAddTraits(.isHeader)
    }
}

/// Quiet group divider of the web's module page: a short label in
/// secondary caption type, then a hairline to the trailing edge.
struct GroupDivider: View {
    let title: String?

    var body: some View {
        HStack(spacing: 8) {
            if let title {
                Text(title)
                    .font(.caption.weight(.medium))
                    .foregroundStyle(.secondary)
                    .fixedSize()
                    .accessibilityAddTraits(.isHeader)
            }
            Rectangle()
                .fill(.separator)
                .frame(height: 1)
                .accessibilityHidden(true)
        }
    }
}
