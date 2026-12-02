import SwiftUI

/// Shared visual helpers on top of the native system. The binding look
/// is defined by docs/Uschi-Design/USCHI_IOS_DESIGN.md (see ADR-0004):
/// dark-only, native controls and semantic colors, the lime
/// AccentColor lives in the asset catalog - not in code.
enum UschiTheme {
    /// The LED matrix surface itself - always pure black, it is not UI.
    static let matrix = Color.black
}

/// Spec card treatment ("Build the overview and its rows"): semantic
/// secondary background, 14 pt radius, 0.5 pt separator stroke at 55%
/// opacity, padding inside the background. Grouped lists and forms
/// draw their own cards - use this only outside them.
struct SpecCard: ViewModifier {
    func body(content: Content) -> some View {
        content
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(.background.secondary, in: .rect(cornerRadius: 14))
            .overlay {
                RoundedRectangle(cornerRadius: 14)
                    .stroke(.separator.opacity(0.55), lineWidth: 0.5)
                    .allowsHitTesting(false)
            }
    }
}

extension View {
    func specCard() -> some View {
        modifier(SpecCard())
    }
}

/// Spec card heading: tinted rounded medium title-size symbol in a
/// 22 pt column, 10 pt gap, primary title2 heading, trailing spacer.
struct CardHeading: View {
    let title: String
    let icon: String

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: icon)
                .font(.title2.weight(.medium))
                .frame(width: 22)
                .foregroundStyle(.tint)
            Text(title)
                .font(.title2)
                .foregroundStyle(.primary)
            Spacer(minLength: 8)
        }
    }
}

/// Status line per spec: a 10 pt status dot centered on the title line,
/// 8 pt gap, independent status color preserved.
struct StatusLine: View {
    let text: String
    var color: Color = .secondary

    var body: some View {
        HStack(spacing: 8) {
            Circle()
                .fill(color)
                .frame(width: 10, height: 10)
            Text(text)
                .foregroundStyle(.secondary)
            Spacer(minLength: 0)
        }
        .accessibilityElement(children: .combine)
    }
}
