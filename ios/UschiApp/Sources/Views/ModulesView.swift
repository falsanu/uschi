import SwiftUI

/// Module screen in the look of the web's module page: the Uschi
/// wordmark up top, the modules as blue tiles in the web's groups with
/// quiet dividers, the custom HUDs (GET /api/huds, #58) as their own
/// group, and "Aus" apart in red at the end. Tapping hits
/// GET /startservice/<route>; the last started tile keeps a light ring
/// (tracked locally, the Pi has no endpoint for the running module).
struct ModulesView: View {
    @ObservedObject var voice: VoiceModel
    @Environment(\.uschiClient) private var client
    @Environment(\.horizontalSizeClass) private var sizeClass
    @Environment(\.scenePhase) private var scenePhase
    // #48: is Uschi on? The card offers "Ein" when not
    @EnvironmentObject private var power: PowerOnModel

    @State private var busyRoute: String?
    @State private var activeRoute: String?
    @State private var failureText: String?
    /// The custom HUDs (issue #58); stays empty when the API is down -
    /// the built-in tiles are always reachable, no error UI (spec #62).
    @State private var huds: [ServiceEntry] = []

    private var columns: [GridItem] {
        // iPhone: three tiles a row like the web's button rows; iPad: more
        [GridItem(.adaptive(minimum: sizeClass == .regular ? 140 : 96), spacing: 10)]
    }

    private var groups: [ServiceGroup] {
        huds.isEmpty ? serviceGroups : serviceGroups + [ServiceGroup(title: customHudsGroupTitle, entries: huds)]
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    PowerOnCard {
                        huds = (try? await client.fetchHuds()) ?? huds
                    }
                    ForEach(groups) { group in
                        VStack(alignment: .leading, spacing: 10) {
                            GroupDivider(title: group.title)
                            LazyVGrid(columns: columns, spacing: 10) {
                                ForEach(group.entries) { entry in
                                    tile(entry)
                                }
                            }
                        }
                    }
                    VStack(alignment: .leading, spacing: 10) {
                        GroupDivider(title: nil)
                        LazyVGrid(columns: columns, spacing: 10) {
                            tile(offEntry, destructive: true)
                        }
                    }
                }
                .padding(.horizontal)
                .padding(.top, 8)
                .padding(.bottom, 24)
                .frame(maxWidth: 760)
                .frame(maxWidth: .infinity)
            }
            .safeAreaInset(edge: .bottom) {
                VStack(spacing: 8) {
                    if let failureText {
                        StatusLine(text: failureText, color: .red)
                    }
                    if !VoiceAnswerView.isEmpty(voice) {
                        VoiceAnswerView(model: voice)
                    }
                    PushToTalkButton(model: voice)
                }
                .frame(maxWidth: 760)
                .padding(.horizontal)
                .padding(.vertical, 10)
                .frame(maxWidth: .infinity)
                .background(.thinMaterial)
            }
            // a light tick when a module started
            .sensoryFeedback(.success, trigger: activeRoute)
            .navigationTitle("Module")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .principal) {
                    UschiWordmark(logoSize: 28, font: .title3, listening: voice.listening)
                }
            }
            .task {
                async let check: Void = power.refresh()
                huds = (try? await client.fetchHuds()) ?? []
                await check
            }
            .refreshable {
                async let check: Void = power.refresh()
                huds = (try? await client.fetchHuds()) ?? huds
                await check
            }
            // back from the background: Uschi may have been switched
            .onChange(of: scenePhase) { _, phase in
                if phase == .active {
                    Task { await power.refresh() }
                }
            }
        }
    }

    private func tile(_ entry: ServiceEntry, destructive: Bool = false) -> some View {
        ModuleButton(
            entry: entry,
            destructive: destructive,
            vertical: true,
            active: activeRoute == entry.route && busyRoute == nil,
            busy: busyRoute == entry.route
        ) {
            activate(entry)
        }
    }

    private func activate(_ entry: ServiceEntry) {
        guard busyRoute == nil else { return }
        busyRoute = entry.route
        failureText = nil
        Task {
            defer { busyRoute = nil }
            do {
                try await client.startService(entry.route)
                activeRoute = entry.route
            } catch {
                failureText = "\(entry.label) konnte nicht gestartet werden: \(error.localizedDescription)"
                await power.refresh() // maybe Uschi is off: show the card
            }
        }
    }
}
