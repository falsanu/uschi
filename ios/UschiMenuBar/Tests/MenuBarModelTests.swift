import Testing
import Foundation
@testable import UschiMenuBar

/// The menu state of the menu bar app (issue #49): the checkmark for
/// the active service is tracked locally, starting without assumption.

@MainActor
@Test func menuStartsWithoutAssumption() {
    let model = MenuBarModel()
    #expect(model.activeRoute == nil)
    #expect(model.versionLine == "App v— · Uschi v—")
    #expect(model.errorText == nil)
}

@MainActor
@Test func menuOffersTheCatalogServicesPlusOff() {
    let entries = MenuBarModel().allEntries
    #expect(entries.count == serviceCatalog.count + 1)
    #expect(entries.map(\.route) == serviceCatalog.map(\.route) + [offEntry.route])
}

@MainActor
@Test func switchingMovesTheCheckmark() async {
    var started: [String] = []
    let model = MenuBarModel(startService: { route in started.append(route) })

    await model.select("draw")
    #expect(model.activeRoute == "draw")
    #expect(model.errorText == nil)

    await model.select(offEntry.route)
    #expect(model.activeRoute == "off")

    #expect(started == ["draw", "off"])
}

@MainActor
@Test func failedSwitchKeepsThePreviousService() async {
    var failNext = true
    let model = MenuBarModel(startService: { _ in
        if failNext {
            failNext = false
            throw APIError.badResponse
        }
    })

    await model.select("hud")
    #expect(model.activeRoute == nil)
    #expect(model.errorText == APIError.badResponse.localizedDescription)

    // the next successful switch clears the error again
    await model.select("soccer")
    #expect(model.activeRoute == "soccer")
    #expect(model.errorText == nil)
}

@MainActor
@Test func versionLineCarriesBothIdsAndHighlightsDrift() async {
    let model = MenuBarModel(fetchVersion: { "1.1.0" }, appVersion: "2.5.0")
    await model.refreshVersion()
    #expect(model.versionLine == "App v2.5.0 · Uschi v1.1.0")
    #expect(model.isOutOfSync == true)

    let synced = MenuBarModel(fetchVersion: { "2.5.0" }, appVersion: "2.5.0")
    await synced.refreshVersion()
    #expect(synced.versionLine == "App v2.5.0 · Uschi v2.5.0")
    #expect(synced.isOutOfSync == false)

    let offline = MenuBarModel(fetchVersion: { nil }, appVersion: "2.5.0")
    await offline.refreshVersion()
    #expect(offline.versionLine == "App v2.5.0 · Uschi v—")
    #expect(offline.isOutOfSync == false)
}

// The custom HUDs (issue #58): they append behind the catalog, in file
// order, and a failed fetch keeps the menu fully usable.

@MainActor
@Test func hudsAppendBehindTheCatalogAndBeforeOff() async {
    let huds = [
        ServiceEntry(route: "hud/wochenende", label: "Wochenende", icon: "square.grid.2x2"),
        ServiceEntry(route: "hud/still", label: "Still", icon: "square.grid.2x2"),
    ]
    let model = MenuBarModel(fetchHuds: { huds })
    await model.refreshHuds()
    let entries = model.allEntries
    #expect(entries.count == serviceCatalog.count + 3)
    #expect(entries[serviceCatalog.count].route == "hud/wochenende")
    #expect(entries[serviceCatalog.count + 1].route == "hud/still")
    #expect(entries.last?.route == offEntry.route)
}

@MainActor
@Test func withoutHudsTheMenuKeepsTheCatalogShape() async {
    let model = MenuBarModel() // fetchHuds defaults to []
    await model.refreshHuds()
    #expect(model.allEntries.count == serviceCatalog.count + 1)
    #expect(model.huds.isEmpty)
}

@MainActor
@Test func switchingAHudWorksLikeAnyService() async {
    var started: [String] = []
    let model = MenuBarModel(
        startService: { route in started.append(route) },
        fetchHuds: {
            [ServiceEntry(route: "hud/wochenende", label: "Wochenende", icon: "square.grid.2x2")]
        }
    )
    await model.refreshHuds()
    await model.select("hud/wochenende")
    #expect(model.activeRoute == "hud/wochenende")
    #expect(started == ["hud/wochenende"])
}

// The live search: typing filters case-insensitively over the labels
// of catalog, custom HUDs and "off"; an empty search shows everything.
@MainActor
@Test func searchFiltersTheEntriesByLabel() async {
    let model = MenuBarModel(
        fetchHuds: {
            [ServiceEntry(route: "hud/flitzer", label: "Flitzer-HUD", icon: "square.grid.2x2")]
        }
    )
    await model.refreshHuds()

    // without a search: catalog + hud + off
    #expect(model.filteredEntries.count == serviceCatalog.count + 2)

    model.searchText = "fl"
    let labels = model.filteredEntries.map(\.label)
    #expect(labels.contains("Fluidd"))
    #expect(labels.contains("Flitzer-HUD"))
    #expect(!labels.contains("HUD"))
    #expect(!labels.contains("Aus"))
    #expect(labels.count == 2)

    // whitespace-only counts as no search
    model.searchText = "   "
    #expect(model.filteredEntries.count == serviceCatalog.count + 2)

    // no match: empty result, the view shows "Keine Treffer"
    model.searchText = "qq"
    #expect(model.filteredEntries.isEmpty)

    // a search term that only survives in the huds
    model.searchText = "Flitzer"
    #expect(model.filteredEntries.map(\.label) == ["Flitzer-HUD"])
}

@MainActor
@Test func groupsFollowTheWebAndFilterBySearch() async {
    let model = MenuBarModel()
    #expect(model.filteredGroups.map(\.title) == ["Übersicht", "Zuhause", "News & Spaß", "Ambiente & Medien"])

    model.searchText = "netz"
    #expect(model.filteredGroups.map(\.title) == ["Zuhause"])
    #expect(model.filteredGroups.first?.entries.map(\.route) == ["unifi", "unifidetail"])

    model.searchText = "gibtsnicht"
    #expect(model.filteredGroups.isEmpty)
}

@MainActor
@Test func returnStartsTheFirstHitOnlyWhileSearching() async {
    var started: [String] = []
    let model = MenuBarModel(startService: { started.append($0) })

    await model.startFirstMatch()
    #expect(started.isEmpty)

    model.searchText = "lager"
    await model.startFirstMatch()
    #expect(started == ["campfire"])
    #expect(model.activeRoute == "campfire")
}
