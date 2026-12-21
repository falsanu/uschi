import SwiftUI

@main
struct UschiMenuBarApp: App {
    @StateObject private var settings = SettingsStore()
    @StateObject private var model: MenuBarModel
    @StateObject private var autostart: AutostartController
    @StateObject private var video: VideoModel
    @StateObject private var commute: CommuteModel
    @StateObject private var voice: VoiceModel
    private let client: UschiClient

    init() {
        // bootstrap like the iOS app: the persisted base URL goes
        // straight into the client; the settings field keeps
        // client.baseURL in sync from here on
        let client = UschiClient(baseURL: SettingsStore.storedBaseURL ?? SettingsStore.fallbackURL)
        self.client = client
        _model = StateObject(wrappedValue: MenuBarModel(
            startService: { try await client.startService($0) },
            fetchVersion: { await client.fetchVersion() },
            fetchHuds: { (try? await client.fetchHuds()) ?? [] },
            appVersion: VersionInfo.appVersion() ?? "—"
        ))
        _autostart = StateObject(wrappedValue: AutostartController())
        _video = StateObject(wrappedValue: VideoModel(client: client))
        _commute = StateObject(wrappedValue: CommuteModel(client: client))
        _voice = StateObject(wrappedValue: VoiceModel(client: client))

        // headless smoke verification (see MenuBarSmoke)
        if CommandLine.arguments.contains("--smoke") {
            Task { exit(await MenuBarSmoke.run()) }
        }
    }

    var body: some Scene {
        MenuBarExtra("Uschi", image: "MenuBarIcon") {
            MenuBarContentView(model: model, settings: settings, autostart: autostart, video: video, commute: commute, voice: voice)
                // refreshes the "Uschi v…" line and the custom HUDs every
                // time the menu opens
                .task {
                    await model.refreshVersion()
                    await model.refreshHuds()
                    await video.load()
                    await commute.load()
                }
                // the listening dot, while the window is open
                .task { await voice.watch() }
                .onAppear {
                    client.baseURL = settings.baseURL
                }
                .onChange(of: settings.baseURLString) { _, newValue in
                    client.baseURL = UschiClient.sanitizedBaseURL(newValue) ?? SettingsStore.fallbackURL
                    Task { await model.refreshVersion() }
                }
        }
        // a small window instead of a menu (#89): live previews, grid,
        // text fields that behave like in a window
        .menuBarExtraStyle(.window)
    }
}
