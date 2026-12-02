import SwiftUI

/// Design system oriented on Airframe Pro: near-black background,
/// dark rounded panels with a subtle stroke, lime accent for active
/// elements and primary actions, warning red for failures. The app is
/// a control tool for an LED matrix - dark only, like the reference.
enum UschiTheme {
    static let background = color("#0D0D0F")
    static let panel = color("#1A1A1E")
    static let panelHighlight = color("#232329")
    static let panelStroke = color("#2C2C33")
    static let accent = color("#C8F542")
    static let warning = color("#FF6A5F")
    static let success = color("#9BE86B")

    private static func color(_ hex: String) -> Color {
        Color(hex: hex) ?? .gray
    }
}

/// The reference app's panel: dark rounded rectangle with a subtle
/// stroke, used for every content group instead of plain list rows.
struct PanelBackground: ViewModifier {
    var highlighted: Bool = false

    func body(content: Content) -> some View {
        content
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(
                RoundedRectangle(cornerRadius: 14)
                    .fill(highlighted ? UschiTheme.panelHighlight : UschiTheme.panel)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 14)
                    .strokeBorder(UschiTheme.panelStroke, lineWidth: 1)
            )
    }
}

extension View {
    func panel(highlighted: Bool = false) -> some View {
        modifier(PanelBackground(highlighted: highlighted))
    }
}

/// Panel title: small caps-like label above the content, like the
/// "Blackbox" / "Strom" headers in the reference.
struct PanelTitle: View {
    let text: String

    init(_ text: String) {
        self.text = text
    }

    var body: some View {
        Text(text.uppercased())
            .font(.footnote.weight(.semibold))
            .foregroundStyle(.secondary)
            .tracking(0.6)
    }
}

/// The primary action: lime capsule with black label ("Weiter"-style).
struct AccentButtonStyle: ButtonStyle {
    var prominent = false

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.body.weight(.semibold))
            .frame(maxWidth: .infinity)
            .padding(.vertical, 12)
            .background(
                RoundedRectangle(cornerRadius: 12)
                    .fill(UschiTheme.accent)
                    .opacity(configuration.isPressed ? 0.7 : 1)
            )
            .foregroundStyle(.black)
    }
}

/// Secondary action: dark panel button with stroke ("Abbrechen"-style).
struct PanelButtonStyle: ButtonStyle {
    var destructive = false

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.body.weight(.medium))
            .frame(maxWidth: .infinity)
            .padding(.vertical, 12)
            .background(
                RoundedRectangle(cornerRadius: 12)
                    .fill(UschiTheme.panelHighlight)
                    .opacity(configuration.isPressed ? 0.7 : 1)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 12)
                    .strokeBorder(UschiTheme.panelStroke, lineWidth: 1)
            )
            .foregroundStyle(destructive ? UschiTheme.warning : .white)
    }
}

/// Status chip: rounded pill with a leading dot, like the reference's
/// "Logging Rate 800 Hz" row badges.
struct StatusChip: View {
    let text: String
    var state: ChipState = .neutral

    enum ChipState {
        case neutral
        case success
        case warning

        var color: Color {
            switch self {
            case .neutral: return UschiTheme.accent
            case .success: return UschiTheme.success
            case .warning: return UschiTheme.warning
            }
        }
    }

    var body: some View {
        HStack(spacing: 6) {
            Circle().fill(state.color).frame(width: 8, height: 8)
            Text(text)
                .font(.footnote.weight(.medium))
                .foregroundStyle(.white.opacity(0.85))
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 6)
        .background(Capsule().fill(UschiTheme.panelHighlight))
        .overlay(Capsule().strokeBorder(UschiTheme.panelStroke, lineWidth: 1))
    }
}
