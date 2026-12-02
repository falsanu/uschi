import SwiftUI

/// Module screen: a grid mirroring the 17 service buttons of the web
/// UschiConfigurator plus off. Tapping hits GET /startservice/<route>.
struct ModulesView: View {
    @Environment(\.uschiClient) private var client

    @State private var busyRoute: String?
    @State private var startedLabel: String?
    @State private var failureText: String?

    private let columns = [GridItem(.adaptive(minimum: 120), spacing: 8)]

    var body: some View {
        NavigationStack {
            ScrollView {
                LazyVGrid(columns: columns, spacing: 8) {
                    ForEach(serviceCatalog) { entry in
                        Button {
                            activate(entry)
                        } label: {
                            Text(entry.label)
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.bordered)
                        .disabled(busyRoute != nil)
                    }
                    Button {
                        activate(offEntry)
                    } label: {
                        Text(offEntry.label)
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(.red)
                    .disabled(busyRoute != nil)
                }
                .padding()

                if let startedLabel {
                    Label("Modul \(startedLabel) gestartet", systemImage: "checkmark.circle")
                        .foregroundStyle(.secondary)
                } else if let failureText {
                    Label(failureText, systemImage: "exclamationmark.triangle")
                        .foregroundStyle(.red)
                }
            }
            .navigationTitle("Module")
        }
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
