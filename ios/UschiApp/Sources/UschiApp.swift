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

struct RootView: View {
    let client: UschiClient

    var body: some View {
        TabView {
            ModulesView()
                .tabItem { Label("Module", systemImage: "square.grid.2x2") }
            TextScreenView()
                .tabItem { Label("Text", systemImage: "textformat") }
            DrawScreenView()
                .tabItem { Label("Zeichnen", systemImage: "scribble.variable") }
            TasksScreenView(client: client)
                .tabItem { Label("Tasks", systemImage: "checklist") }
            SettingsScreenView()
                .tabItem { Label("Einstellungen", systemImage: "gearshape") }
        }
    }
}
