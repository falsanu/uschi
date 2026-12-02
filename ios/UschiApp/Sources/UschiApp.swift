import SwiftUI

@main
struct UschiApp: App {
    @StateObject private var settings = SettingsStore()
    private let client: UschiClient

    init() {
        // the settings screen keeps client.baseURL in sync from here on;
        // the bootstrap reads the persisted value directly
        client = UschiClient(baseURL: SettingsStore.storedBaseURL ?? SettingsStore.fallbackURL)
    }

    var body: some Scene {
        WindowGroup {
            RootView(client: client)
                .environmentObject(settings)
                .environment(\.uschiClient, client)
                // Airframe-style: the app is a control tool, dark only
                .preferredColorScheme(.dark)
                .tint(UschiTheme.accent)
                .onAppear { client.baseURL = settings.baseURL }
                .onChange(of: settings.baseURLString) { _, newValue in
                    client.baseURL = UschiClient.sanitizedBaseURL(newValue) ?? SettingsStore.fallbackURL
                }
                .task {
                    // headless smoke verification (see SmokeTest)
                    if CommandLine.arguments.contains("--smoke") {
                        exit(await SmokeTest.run())
                    }
                }
        }
    }
}

/// The five areas of the app, reachable from the tab bar (iPhone) or
/// the sidebar (iPad, like the reference app's session list).
enum Destination: String, Hashable, CaseIterable, Identifiable {
    case modules
    case text
    case draw
    case tasks
    case settings

    var id: String { rawValue }

    var label: String {
        switch self {
        case .modules: return "Module"
        case .text: return "Text"
        case .draw: return "Zeichnen"
        case .tasks: return "Tasks"
        case .settings: return "Einstellungen"
        }
    }

    var icon: String {
        switch self {
        case .modules: return "square.grid.2x2"
        case .text: return "textformat"
        case .draw: return "scribble.variable"
        case .tasks: return "checklist"
        case .settings: return "gearshape"
        }
    }

    /// The `--screen=<destination>` launch argument, for opening a
    /// specific screen headlessly (screenshots, review); nil if absent.
    static func fromLaunchArguments() -> Destination? {
        let prefix = "--screen="
        for argument in CommandLine.arguments.dropFirst() where argument.hasPrefix(prefix) {
            return Destination(rawValue: String(argument.dropFirst(prefix.count)))
        }
        return .modules
    }
}

struct RootView: View {
    let client: UschiClient

    var body: some View {
        // iPad (regular width): sidebar like the reference app;
        // iPhone (compact): tab bar
        if UIDevice.current.userInterfaceIdiom == .pad {
            sidebarLayout
        } else {
            tabLayout
        }
    }

    private var tabLayout: some View {
        TabView {
            ForEach(Destination.allCases) { destination in
                screen(destination)
                    .tabItem { Label(destination.label, systemImage: destination.icon) }
            }
        }
    }

    // --screen=<destination> opens a specific screen (headless review)
    @State private var selectedDestination: Destination? = Destination.fromLaunchArguments()

    private var sidebarLayout: some View {
        NavigationSplitView {
            List(selection: $selectedDestination) {
                ForEach(Destination.allCases) { destination in
                    Label(destination.label, systemImage: destination.icon)
                        .tag(destination)
                }
            }
            .navigationTitle("Uschi")
        } detail: {
            screen(selectedDestination ?? .modules)
        }
    }

    @ViewBuilder
    private func screen(_ destination: Destination) -> some View {
        switch destination {
        case .modules: ModulesView()
        case .text: TextScreenView()
        case .draw: DrawScreenView()
        case .tasks: TasksScreenView(client: client)
        case .settings: SettingsScreenView()
        }
    }
}
