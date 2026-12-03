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
