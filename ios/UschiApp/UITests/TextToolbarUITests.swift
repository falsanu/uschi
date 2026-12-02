import XCTest

/// Reproduces the reported crash: interacting with the Text screen
/// toolbar (alignment segments, font menu) while typing must keep the
/// app in the foreground.
final class TextToolbarUITests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    func testTextToolbarInteractionKeepsAppAlive() {
        let app = XCUIApplication()
        app.launchArguments = ["--screen=text"]
        app.launch()

        // toolbar: alignment segmented control
        let alignment = app.segmentedControls.firstMatch
        XCTAssertTrue(alignment.waitForExistence(timeout: 10), "alignment picker missing")
        alignment.buttons.element(boundBy: 1).tap()
        alignment.buttons.element(boundBy: 2).tap()
        alignment.buttons.element(boundBy: 0).tap()

        // toolbar: font size menu (icon-only, accessibility labeled)
        let fontMenu = app.buttons["Schriftgröße"]
        XCTAssertTrue(fontMenu.waitForExistence(timeout: 5), "font menu missing")
        fontMenu.tap()
        let size = app.buttons["8x16"]
        XCTAssertTrue(size.waitForExistence(timeout: 5), "font size option missing")
        size.tap()

        // typing with the toolbar state changed
        let editor = app.textViews.firstMatch
        XCTAssertTrue(editor.waitForExistence(timeout: 5), "text editor missing")
        editor.tap()
        editor.typeText("Crash?")

        // debounce fires (500 ms), then the app must still be alive
        sleep(3)
        XCTAssertEqual(app.state, .runningForeground, "app left the foreground")
    }
}
