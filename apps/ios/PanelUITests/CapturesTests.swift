import XCTest

/// Captures de chaque écran sur le simulateur, en clair et en sombre. Le dossier vient du workflow (docs/ios.md).
final class CapturesTests: XCTestCase {
    override func setUp() {
        continueAfterFailure = true
    }

    @MainActor
    func testCaptures() {
        let isTablet = UIDevice.current.userInterfaceIdiom == .pad
        for shot in shots where !isTablet || shot.onTablet {
            XCTContext.runActivity(named: shot.name) { _ in capture(shot) }
        }
    }

    @MainActor
    private func capture(_ shot: Shot) {
        let app = XCUIApplication()
        app.launchEnvironment = shot.environment
        app.launchArguments = shot.arguments
        app.launch()
        XCTAssertTrue(app.staticTexts.firstMatch.waitForExistence(timeout: 20), "\(shot.name) : écran vide")
        pause(1.5)
        for label in shot.taps {
            guard tap(label, in: app) else {
                XCTFail("\(shot.name) : « \(label) » introuvable")
                break
            }
            pause(1)
        }
        if shot.network == .lost { pause(2) }
        save(shot.name, .light, "clair")
        save(shot.name, .dark, "sombre")
        XCTAssertEqual(app.state, .runningForeground, "\(shot.name) : application arrêtée")
    }

    /// Bouton d'abord : le même texte peut aussi être un titre. L'élément peut être plus bas dans la page.
    @MainActor
    private func tap(_ label: String, in app: XCUIApplication) -> Bool {
        let hasLabel = NSPredicate(format: "label CONTAINS %@", label)
        let candidates = [app.buttons, app.cells, app.staticTexts, app.otherElements]
        for _ in 0..<5 {
            for query in candidates {
                let element = query.matching(hasLabel).firstMatch
                if element.exists, element.isHittable {
                    element.tap()
                    return true
                }
            }
            app.swipeUp()
        }
        return false
    }

    @MainActor
    private func save(_ name: String, _ appearance: XCUIDevice.Appearance, _ suffix: String) {
        XCUIDevice.shared.appearance = appearance
        pause(0.6)
        guard let folder = ProcessInfo.processInfo.environment["CAPTURES"] else { return }
        let url = URL(filePath: folder)
        do {
            try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
            let image = XCUIScreen.main.screenshot().pngRepresentation
            try image.write(to: url.appending(path: "\(name)-\(suffix).png"))
        } catch {
            XCTFail("\(name) : capture non enregistrée")
        }
    }

    private func pause(_ seconds: Double) {
        Thread.sleep(forTimeInterval: seconds)
    }
}
