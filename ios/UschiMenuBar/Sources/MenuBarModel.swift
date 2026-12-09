import Foundation
import SwiftUI

/// Menu state of the menu bar app. The checkmark is tracked locally:
/// the webserver has no endpoint for the currently running service, so
/// the app only knows what it switched last (decision in issue #49).
/// At launch there is no assumption - `activeRoute` is nil and no entry
/// carries a checkmark until the first switch from this Mac.
@MainActor
final class MenuBarModel: ObservableObject {
    /// The route of the last successfully switched service, nil until
    /// the first switch ("off" switches everything off, like the web).
    @Published private(set) var activeRoute: String?
    /// "Uschi v<x.y.z>" from GET /api/status; "Uschi v—" when the Pi is
    /// unreachable, older than issue #44, or the field is absent.
    @Published private(set) var versionLabel = "Uschi v—"
    /// Short message of the last failed REST call, shown at the bottom
    /// of the menu; cleared by the next successful switch.
    @Published private(set) var errorText: String?
    /// The custom HUDs (GET /api/huds, issue #58) behind the built-in
    /// services; empty while the API is down or has none.
    @Published private(set) var huds: [ServiceEntry] = []

    private let startService: (_ route: String) async throws -> Void
    private let fetchVersion: () async -> String?
    private let fetchHuds: () async -> [ServiceEntry]

    /// `startService`/`fetchVersion`/`fetchHuds` are injected as closures
    /// so the menu logic stays testable without a live server; the app
    /// wires them to the shared `UschiClient`.
    init(
        startService: @escaping (_ route: String) async throws -> Void = { _ in },
        fetchVersion: @escaping () async -> String? = { nil },
        fetchHuds: @escaping () async -> [ServiceEntry] = { [] }
    ) {
        self.startService = startService
        self.fetchVersion = fetchVersion
        self.fetchHuds = fetchHuds
    }

    /// The menu entries: the services from the catalog, then the custom
    /// HUDs in file order (#58), then "off".
    var allEntries: [ServiceEntry] { serviceCatalog + huds + [offEntry] }

    func isActive(_ entry: ServiceEntry) -> Bool {
        activeRoute == entry.route
    }

    /// Switches the service on the Pi and moves the checkmark on
    /// success; on failure the previous state stays and the error is
    /// surfaced in the menu.
    func select(_ route: String) async {
        do {
            try await startService(route)
            activeRoute = route
            errorText = nil
        } catch {
            errorText = error.localizedDescription
        }
    }

    func refreshVersion() async {
        let version = await fetchVersion()
        versionLabel = version.map { "Uschi v\($0)" } ?? "Uschi v—"
    }

    /// Reloads the custom HUDs (#58); a failed fetch keeps the last list
    /// (or none) - the built-in entries never depend on the API.
    func refreshHuds() async {
        huds = await fetchHuds()
    }

    /// Picker binding for the service section of the menu.
    var serviceSelection: Binding<String?> {
        Binding(
            get: { self.activeRoute },
            set: { route in
                guard let route else { return }
                Task { await self.select(route) }
            }
        )
    }
}
