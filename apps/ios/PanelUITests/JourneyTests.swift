import XCTest

/// Parcours complet, avec le vrai client réseau, contre l'API factice (apps/web/scripts/mock-api.mjs) lancée par le
/// workflow avec `MOCK_LOGGED_IN=0` et `MOCK_ANNOUNCEMENTS=0`.
final class JourneyTests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    @MainActor
    func testJourney() throws {
        try XCTSkipUnless(ProcessInfo.processInfo.environment["MOCK_API"] == "1", "API factice absente")
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(fr)", "-AppleLocale", "fr_FR"]
        app.launch()

        // Identifiants refusés, puis acceptés.
        press(app.buttons["Compte Panel"])
        type("faux", in: app.textFields["Nom d’utilisateur"])
        type("motdepasse", in: app.secureTextFields["Mot de passe"])
        press(app.buttons["Se connecter"])
        XCTAssertTrue(app.staticTexts["Identifiants invalides"].waitForExistence(timeout: 10))
        type("demo", in: app.textFields["Nom d’utilisateur"], replacing: 4)
        press(app.buttons["Se connecter"])
        declinePasswordSaving()

        // Un devoir coché le reste après un redémarrage, sans se reconnecter.
        openTab("Cahier", in: app)
        let toDo = app.buttons.matching(NSPredicate(format: "label ENDSWITH ' : fait' AND value == 'À faire'")).firstMatch
        XCTAssertTrue(toDo.waitForExistence(timeout: 20))
        let label = toDo.label
        let done = NSPredicate(format: "label == %@ AND value == 'Effectué'", label)
        let before = app.buttons.matching(done).count
        toDo.tap()
        XCTAssertTrue(app.buttons.matching(done).element(boundBy: before).waitForExistence(timeout: 10))
        app.terminate()
        app.launch()
        openTab("Cahier", in: app)
        XCTAssertTrue(app.buttons.matching(done).element(boundBy: before).waitForExistence(timeout: 20))

        // Déconnexion : l'application n'ouvre plus aucune page, même relancée.
        openTab("Plus", in: app)
        let logout = app.buttons["Se déconnecter"]
        for _ in 0..<4 where !logout.isHittable { app.swipeUp() }
        press(logout)
        press(app.alerts.buttons["Se déconnecter"])
        XCTAssertTrue(app.buttons["Compte Panel"].waitForExistence(timeout: 20))
        app.terminate()
        app.launch()
        XCTAssertTrue(app.buttons["Compte Panel"].waitForExistence(timeout: 20))
        XCTAssertFalse(app.tabBars.firstMatch.exists)
    }

    @MainActor
    private func press(_ element: XCUIElement) {
        XCTAssertTrue(element.waitForExistence(timeout: 20), "\(element) introuvable")
        element.tap()
    }

    @MainActor
    private func openTab(_ name: String, in app: XCUIApplication) {
        press(app.tabBars.buttons[name])
    }

    @MainActor
    private func type(_ text: String, in field: XCUIElement, replacing count: Int = 0) {
        press(field)
        field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: count) + text)
    }

    /// iOS propose parfois d'enregistrer le mot de passe, dans la langue du simulateur.
    @MainActor
    private func declinePasswordSaving() {
        let system = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        for label in ["Not Now", "Plus tard"] where system.buttons[label].waitForExistence(timeout: 3) {
            system.buttons[label].tap()
            return
        }
    }
}
