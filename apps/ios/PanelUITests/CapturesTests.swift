import XCTest

/// Captures de chaque écran sur le simulateur, en clair et en sombre. Le dossier vient du workflow (docs/ios.md).
final class CapturesTests: XCTestCase {
    override func setUp() {
        continueAfterFailure = true
    }

    @MainActor func testAccueil() throws {
        let app = XCUIApplication()
        app.launch()
        XCTAssertTrue(app.staticTexts["Panel"].firstMatch.waitForExistence(timeout: 30))
        try capture("accueil")
    }

    @MainActor private func capture(_ name: String) throws {
        for (appearance, suffix) in [(XCUIDevice.Appearance.light, "clair"), (.dark, "sombre")] {
            XCUIDevice.shared.appearance = appearance
            Thread.sleep(forTimeInterval: 1)
            let image = XCUIScreen.main.screenshot().pngRepresentation
            guard let folder = ProcessInfo.processInfo.environment["CAPTURES"] else { continue }
            let url = URL(filePath: folder)
            try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
            try image.write(to: url.appending(path: "\(name)-\(suffix).png"))
        }
    }
}
