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
                // USCHI_IOS_DESIGN.md: dark-only appearance throughout,
                // the blue AccentColor comes from the asset catalog
                .preferredColorScheme(.dark)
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

/// The areas of the app, reachable from the tab bar (iPhone) or the
/// sidebar (iPad, like the reference app's session list), in Jan's order:
/// Module, Video, Todos, Text first (the iPhone tab bar shows four plus More;
/// Sprechen, Tasks, Zeichnen, GIF-Suche and Einstellungen sit behind More;
/// the push-to-talk button is on the Module screen too).
enum Destination: String, Hashable, CaseIterable, Identifiable {
    case modules
    case video
    case todos
    case text
    case voice
    case tasks
    case draw
    case gifs
    // #110: behind More on the iPhone, the first four stay as they are
    case commute
    case settings

    var id: String { rawValue }

    var label: String {
        switch self {
        case .modules: return "Module"
        case .text: return "Text"
        case .voice: return "Sprechen"
        case .draw: return "Zeichnen"
        case .gifs: return "GIF-Suche"
        case .video: return "Video"
        case .commute: return "Weg"
        case .todos: return "ToDos"
        case .tasks: return "Tasks"
        case .settings: return "Einstellungen"
        }
    }

    var icon: String {
        switch self {
        case .modules: return "square.grid.2x2"
        case .text: return "textformat"
        case .voice: return "mic"
        case .draw: return "scribble.variable"
        case .gifs: return "sparkle.magnifyingglass"
        case .video: return "play.rectangle"
        case .commute: return "point.topleft.down.to.point.bottomright.curvepath"
        case .todos: return "checklist"
        case .tasks: return "calendar"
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
    // shared by the Todos and Tasks screens: one roster, one load
    @StateObject private var tasksModel: TasksViewModel
    @StateObject private var videoModel: VideoModel
    @StateObject private var commuteModel: CommuteModel
    @StateObject private var voiceModel: VoiceModel
    @Environment(\.scenePhase) private var scenePhase
    // the "Ein" flow of the unreachable states (#48), shared by all screens
    @StateObject private var powerModel: PowerOnModel

    init(client: UschiClient) {
        self.client = client
        _tasksModel = StateObject(wrappedValue: TasksViewModel(client: client))
        _videoModel = StateObject(wrappedValue: VideoModel(client: client))
        _commuteModel = StateObject(wrappedValue: CommuteModel(client: client))
        _voiceModel = StateObject(wrappedValue: VoiceModel(client: client))
        _powerModel = StateObject(wrappedValue: PowerOnModel(
            powerSwitch: makePowerSwitch(),
            probe: { (try? await client.ping()) != nil }
        ))
    }

    var body: some View {
        // iPad (regular width): sidebar like the reference app;
        // iPhone (compact): tab bar
        Group {
            if UIDevice.current.userInterfaceIdiom == .pad {
                sidebarLayout
            } else {
                tabLayout
            }
        }
        .environmentObject(powerModel)
        // the listening dot stays current while the app is in front
        .task(id: scenePhase) {
            if scenePhase == .active { await voiceModel.watch() }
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
    @State private var columnVisibility: NavigationSplitViewVisibility = .all

    private var sidebarLayout: some View {
        NavigationSplitView(columnVisibility: $columnVisibility) {
            List(selection: $selectedDestination) {
                ForEach(Destination.allCases) { destination in
                    Label(destination.label, systemImage: destination.icon)
                        .tag(destination)
                }
            }
            .navigationTitle("Uschi")
            // USCHI_IOS_DESIGN.md "Build an iPad workspace": sidebar
            // requests 260 pt minimum, 280 ideal and 340 maximum
            .navigationSplitViewColumnWidth(min: 260, ideal: 280, max: 340)
        } detail: {
            screen(selectedDestination ?? .modules)
        }
    }

    @ViewBuilder
    private func screen(_ destination: Destination) -> some View {
        switch destination {
        case .modules: ModulesView(voice: voiceModel)
        case .text: TextScreenView()
        case .voice: VoiceScreenView(model: voiceModel)
        case .draw: DrawScreenView()
        case .gifs: GifsScreenView()
        case .video: VideoScreenView(model: videoModel)
        case .commute: CommuteScreenView(model: commuteModel)
        case .todos: TodosScreenView(model: tasksModel)
        case .tasks: TasksScreenView(model: tasksModel)
        case .settings: SettingsScreenView()
        }
    }
}
