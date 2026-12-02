import SwiftUI

/// Module screen: a tile grid mirroring the 17 service buttons of the
/// web UschiConfigurator plus off. Tapping hits GET /startservice/<route>.
struct ModulesView: View {
    @Environment(\.uschiClient) private var client

    @State private var busyRoute: String?
    @State private var startedLabel: String?
    @State private var failureText: String?

    private let columns = [GridItem(.adaptive(minimum: 130), spacing: 10)]

    var body: some View {
        NavigationStack {
            ZStack {
                UschiTheme.background.ignoresSafeArea()
                ScrollView {
                    LazyVGrid(columns: columns, spacing: 10) {
                        ForEach(serviceCatalog) { entry in
                            moduleTile(entry)
                        }
                        offTile
                    }
                    .padding()
                }
                .safeAreaInset(edge: .bottom) {
                    if let startedLabel {
                        StatusChip(text: "Modul \(startedLabel) gestartet", state: .success)
                            .padding(.bottom, 8)
                    } else if let failureText {
                        StatusChip(text: failureText, state: .warning)
                            .padding(.bottom, 8)
                    }
                }
            }
            .navigationTitle("Module")
        }
    }

    private func moduleTile(_ entry: ServiceEntry) -> some View {
        Button {
            activate(entry)
        } label: {
            VStack(spacing: 8) {
                Image(systemName: entry.icon)
                    .font(.title2)
                    .foregroundStyle(busyRoute == entry.route ? UschiTheme.accent : .white)
                Text(entry.label)
                    .font(.footnote.weight(.medium))
                    .foregroundStyle(.white.opacity(0.85))
                    .multilineTextAlignment(.center)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 14)
        }
        .buttonStyle(TileButtonStyle(highlighted: busyRoute == entry.route))
        .disabled(busyRoute != nil)
    }

    private var offTile: some View {
        Button {
            activate(offEntry)
        } label: {
            VStack(spacing: 8) {
                Image(systemName: offEntry.icon)
                    .font(.title2)
                    .foregroundStyle(UschiTheme.warning)
                Text(offEntry.label)
                    .font(.footnote.weight(.medium))
                    .foregroundStyle(.white.opacity(0.85))
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 14)
        }
        .buttonStyle(TileButtonStyle(highlighted: busyRoute == offEntry.route))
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

/// Module tile: the reference app's panel look, with a lime stroke on
/// the highlighted (busy) tile.
struct TileButtonStyle: ButtonStyle {
    var highlighted = false

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .background(
                RoundedRectangle(cornerRadius: 14)
                    .fill(highlighted ? UschiTheme.panelHighlight : UschiTheme.panel)
                    .opacity(configuration.isPressed ? 0.7 : 1)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 14)
                    .strokeBorder(
                        highlighted ? UschiTheme.accent : UschiTheme.panelStroke,
                        lineWidth: highlighted ? 1.5 : 1
                    )
            )
    }
}
