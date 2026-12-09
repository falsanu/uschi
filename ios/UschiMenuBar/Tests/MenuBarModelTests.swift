import Testing
import Foundation
@testable import UschiMenuBar

/// The menu state of the menu bar app (issue #49): the checkmark for
/// the active service is tracked locally, starting without assumption.

@MainActor
@Test func menuStartsWithoutAssumption() {
    let model = MenuBarModel()
    #expect(model.activeRoute == nil)
    #expect(model.versionLabel == "Uschi v—")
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
@Test func versionLabelFollowsTheStatusEndpoint() async {
    let model = MenuBarModel(fetchVersion: { "1.1.0" })
    await model.refreshVersion()
    #expect(model.versionLabel == "Uschi v1.1.0")

    let offline = MenuBarModel(fetchVersion: { nil })
    await offline.refreshVersion()
    #expect(offline.versionLabel == "Uschi v—")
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
