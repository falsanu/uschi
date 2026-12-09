import SwiftUI

/// Module screen: a tile grid mirroring the 17 service buttons of the
/// web UschiConfigurator plus off, then the custom HUDs (GET /api/huds,
/// issue #58) in file order. Tapping hits GET /startservice/<route>.
struct ModulesView: View {
    @Environment(\.uschiClient) private var client

    @State private var busyRoute: String?
    @State private var startedLabel: String?
    @State private var failureText: String?
    /// The custom HUDs (issue #58); stays empty when the API is down -
    /// the built-in tiles are always reachable, no error UI (spec #62).
    @State private var huds: [ServiceEntry] = []

    private let columns = [GridItem(.adaptive(minimum: 130), spacing: 12)]

    var body: some View {
        NavigationStack {
            ScrollView {
                LazyVGrid(columns: columns, spacing: 12) {
                    ForEach(serviceCatalog) { entry in
                        moduleCard(entry)
                    }
                    ForEach(huds) { entry in
                        moduleCard(entry)
                    }
                    offCard
                }
                .padding()
                .safeAreaInset(edge: .bottom) {
                    if let startedLabel {
                        StatusLine(text: "Modul \(startedLabel) gestartet", color: .green)
                            .padding(.bottom, 8)
                    } else if let failureText {
                        StatusLine(text: failureText, color: .red)
                            .padding(.bottom, 8)
                    }
                }
            }
            .navigationTitle("Module")
            .task {
                huds = (try? await client.fetchHuds()) ?? []
            }
        }
    }

    private func moduleCard(_ entry: ServiceEntry) -> some View {
        ActionCardButton(
            icon: entry.icon,
            title: entry.label,
            busy: busyRoute == entry.route
        ) {
            activate(entry)
        }
        .disabled(busyRoute != nil)
    }

    private var offCard: some View {
        ActionCardButton(
            icon: offEntry.icon,
            title: offEntry.label,
            destructive: true,
            busy: busyRoute == offEntry.route
        ) {
            activate(offEntry)
        }
        .disabled(busyRoute != nil)
    }

    private func activate(_ entry: ServiceEntry) {
        guard busyRoute == nil else { return }
        busyRoute = entry.route
        startedLabel = nil
        failureText = nil
        Task {
            defer { busyRoute = nil }
            do {
                try await client.startService(entry.route)
                startedLabel = entry.label
            } catch {
                failureText = "\(entry.label) konnte nicht gestartet werden: \(error.localizedDescription)"
            }
        }
    }
}

/// Spec action card ("Action card construction and state"): one Button
/// per card, symbol above the text, content insets 12 top / 20 leading /
/// 16 bottom / 20 trailing, 18 pt rounded rectangle with a 1 pt stroke
/// covering the whole hit area. Available: primary at 8% fill, accent at
/// 34% stroke; pressed: primary at 15%, scale 0.985 (honoring Reduce
/// Motion); the busy card is the active state (accent stroke at 65%).
struct ActionCardButton: View {
    let icon: String
    let title: String
    var destructive = false
    var busy = false
    let action: () -> Void

    @Environment(\.horizontalSizeClass) private var sizeClass

    var body: some View {
        Button(action: action) {
            VStack(spacing: 10) {
                Image(systemName: icon)
                    .font(.title.weight(.medium))
                    .foregroundStyle(destructive ? Color.red : Color.accentColor)
                Text(title)
                    .font(.headline)
                    .foregroundStyle(.primary)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .padding(EdgeInsets(top: 12, leading: 12, bottom: 16, trailing: 12))
        }
        .buttonStyle(ActionCardStyle(busy: busy))
        .modifier(TileSizing(regular: sizeClass == .regular))
        .accessibilityLabel(title)
        .accessibilityAddTraits(busy ? .isSelected : [])
    }
}

/// iPad: squares via the aspect ratio. iPhone: the aspectRatio(nil)
/// no-op turned out to hug the content instead, so the compact tile
/// gets its height fixed and lets the grid's equal column widths rule.
private struct TileSizing: ViewModifier {
    var regular: Bool

    func body(content: Content) -> some View {
        if regular {
            content.aspectRatio(1, contentMode: .fit)
        } else {
            content.frame(height: 88)
        }
    }
}

private struct ActionCardStyle: ButtonStyle {
    var busy: Bool

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func makeBody(configuration: Configuration) -> some View {
        let pressed = configuration.isPressed
        return configuration.label
            .background(
                RoundedRectangle(cornerRadius: 18)
                    .fill(Color.primary.opacity(pressed ? 0.15 : 0.08))
            )
            .overlay(
                RoundedRectangle(cornerRadius: 18)
                    .strokeBorder(
                        busy ? Color.accentColor.opacity(0.65) : Color.accentColor.opacity(0.34),
                        lineWidth: 1
                    )
            )
            .scaleEffect(pressed && !reduceMotion ? 0.985 : 1)
            .clipShape(RoundedRectangle(cornerRadius: 18))
    }
}
