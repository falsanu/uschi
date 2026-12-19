import SwiftUI

/// A module button in the web's look: solid Uschi blue (or red for
/// "Aus") with dark lettering, symbol plus label. `vertical` stacks the
/// symbol above the label (iOS tiles); otherwise they sit side by side
/// (menu bar chips). The last started module gets a light ring, a busy
/// one a spinner in place of its symbol.
struct ModuleButton: View {
    let entry: ServiceEntry
    var destructive = false
    var vertical = false
    var active = false
    var busy = false
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            if vertical {
                VStack(spacing: 6) {
                    symbol.font(.title3.weight(.semibold))
                    title
                }
                .frame(maxWidth: .infinity, minHeight: 72)
                .padding(.horizontal, 6)
            } else {
                HStack(spacing: 6) {
                    symbol.font(.callout.weight(.semibold)).frame(width: 16)
                    title
                    Spacer(minLength: 0)
                }
                .padding(.horizontal, 8)
                .frame(maxWidth: .infinity, minHeight: 28)
            }
        }
        .buttonStyle(ModuleButtonStyle(destructive: destructive, active: active, cornerRadius: vertical ? 14 : 7))
        .accessibilityLabel(entry.label)
        .accessibilityAddTraits(active ? .isSelected : [])
    }

    @ViewBuilder
    private var symbol: some View {
        if busy {
            ProgressView()
                .controlSize(.small)
                .tint(foreground)
        } else {
            Image(systemName: entry.icon)
        }
    }

    private var title: some View {
        Text(entry.label)
            .font(vertical ? .subheadline.weight(.semibold) : .callout.weight(.semibold))
            .lineLimit(1)
            .minimumScaleFactor(0.7)
    }

    /// Spec: black on solid accent blue; white on the red off button,
    /// as the web's auto contrast picks it.
    private var foreground: Color { destructive ? .white : .black }
}

struct ModuleButtonStyle: ButtonStyle {
    var destructive = false
    var active = false
    var cornerRadius: CGFloat = 8
    /// finger down / finger up, for push-to-talk
    var onPress: ((Bool) -> Void)?

    @Environment(\.isEnabled) private var isEnabled
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func makeBody(configuration: Configuration) -> some View {
        let pressed = configuration.isPressed
        let shape = RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
        return configuration.label
            .onChange(of: pressed) { _, isPressed in onPress?(isPressed) }
            .foregroundStyle(destructive ? Color.white : Color.black)
            .background {
                ZStack {
                    if destructive {
                        shape.fill(UschiBrand.offRed)
                    } else {
                        shape.fill(UschiBrand.buttonGradient)
                    }
                    // a soft top highlight, like light on an LED lens
                    shape.fill(LinearGradient(
                        colors: [.white.opacity(0.18), .clear],
                        startPoint: .top,
                        endPoint: .center
                    ))
                    if pressed {
                        shape.fill(.black.opacity(0.18))
                    }
                }
            }
            .overlay {
                if active {
                    shape.strokeBorder(.white.opacity(0.9), lineWidth: 2)
                }
            }
            .shadow(color: (destructive ? UschiBrand.offRed : UschiBrand.blue5).opacity(active ? 0.55 : 0.0), radius: 8)
            .contentShape(shape)
            .opacity(isEnabled ? 1 : 0.55)
            .scaleEffect(pressed && !reduceMotion ? 0.97 : 1)
            .animation(reduceMotion ? nil : .easeOut(duration: 0.12), value: pressed)
    }
}

/// A Nextcloud video as a preview tile (16:9 frame, name below), as in
/// the web's video grid. Used by the iOS video screen and the menu bar.
struct NextcloudVideoTile: View {
    let video: NextcloudVideo
    let previewURL: URL?
    var disabled = false
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 4) {
                Color.secondary.opacity(0.15)
                    .aspectRatio(16 / 9, contentMode: .fit)
                    .overlay {
                        AsyncImage(url: previewURL) { image in
                            image.resizable().scaledToFill()
                        } placeholder: {
                            Image(systemName: "film")
                                .font(.title3)
                                .foregroundStyle(.secondary)
                        }
                    }
                    .overlay(alignment: .center) {
                        Image(systemName: "play.circle.fill")
                            .font(.title2)
                            .symbolRenderingMode(.palette)
                            .foregroundStyle(.white, .black.opacity(0.45))
                            .shadow(radius: 2)
                    }
                    .clipShape(.rect(cornerRadius: 8))
                    .accessibilityHidden(true)
                Text(video.name)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                    .truncationMode(.middle)
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .disabled(disabled)
        .accessibilityLabel("\(video.name) abspielen")
    }
}
