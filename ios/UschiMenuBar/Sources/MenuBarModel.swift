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
    /// The Uschi version from GET /api/status (issue #44); nil until
    /// the first successful fetch or when the Pi is unreachable.
    @Published private(set) var serverVersion: String?
    /// Short message of the last failed REST call, shown at the bottom
    /// of the menu; cleared by the next successful switch.
    @Published private(set) var errorText: String?
    /// The custom HUDs (GET /api/huds, issue #58) behind the built-in
    /// services; empty while the API is down or has none.
    @Published private(set) var huds: [ServiceEntry] = []
    /// Live search over the menu entries: typing filters
    /// case-insensitively over the labels of catalog, custom HUDs and
    /// "off"; an empty (or whitespace-only) search shows everything.
    @Published var searchText = ""

    private let startService: (_ route: String) async throws -> Void
    private let fetchVersion: () async -> String?
    private let fetchHuds: () async -> [ServiceEntry]
    /// The app's own marketing version (App-ID), injected so the tests
    /// stay deterministic; the app passes its bundle version.
    let appVersion: String

    /// `startService`/`fetchVersion`/`fetchHuds` are injected as closures
    /// so the menu logic stays testable without a live server; the app
    /// wires them to the shared `UschiClient`.
    init(
        startService: @escaping (_ route: String) async throws -> Void = { _ in },
        fetchVersion: @escaping () async -> String? = { nil },
        fetchHuds: @escaping () async -> [ServiceEntry] = { [] },
        appVersion: String = "—"
    ) {
        self.startService = startService
        self.fetchVersion = fetchVersion
        self.fetchHuds = fetchHuds
        self.appVersion = appVersion
    }

    /// The menu entries: the services from the catalog, then the custom
    /// HUDs in file order (#58), then "off".
    var allEntries: [ServiceEntry] { serviceCatalog + huds + [offEntry] }

    /// The entries after the search filter: every label containing the
    /// typed text (case-insensitive), or all entries without a search.
    var filteredEntries: [ServiceEntry] {
        let query = searchText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty else { return allEntries }
        return allEntries.filter { $0.label.localizedCaseInsensitiveContains(query) }
    }

    /// The module groups for the window (#89): the web's groups, then
    /// the custom HUDs, each filtered by the search; empty groups drop
    /// out. "off" is not part of it, the window shows it on its own.
    var filteredGroups: [ServiceGroup] {
        let query = searchText.trimmingCharacters(in: .whitespacesAndNewlines)
        var groups = serviceGroups
        if !huds.isEmpty {
            groups.append(ServiceGroup(title: customHudsGroupTitle, entries: huds))
        }
        guard !query.isEmpty else { return groups }
        return groups.compactMap { group in
            let hits = group.entries.filter { $0.label.localizedCaseInsensitiveContains(query) }
            return hits.isEmpty ? nil : ServiceGroup(title: group.title, entries: hits)
        }
    }

    /// Return in the search field starts the first hit (only while
    /// searching, so a stray Return does not start the first module).
    func startFirstMatch() async {
        let query = searchText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty, let first = filteredEntries.first else { return }
        await select(first.route)
    }

    /// Both IDs on one line: the app version (App-ID) and the Uschi
    /// version on the Pi (UschiID from GET /api/status). "—" marks an
    /// unknown version.
    var versionLine: String {
        "App v\(appVersion) · Uschi v\(serverVersion ?? "—")"
    }

    /// A known mismatch gets the gentle orange warning tint; unknown
    /// versions stay neutral (see VersionInfo).
    var isOutOfSync: Bool {
        VersionInfo.isOutOfSync(app: appVersion, server: serverVersion)
    }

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
        serverVersion = await fetchVersion()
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
