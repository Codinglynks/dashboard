#if DEBUG
import UIKit

/// Ouverture par les tests : réponses enregistrées, heure figée et page choisie viennent de l'environnement
/// (PanelUITests/Shots.swift). Rien de ce fichier n'existe dans une version publiée.
enum TestLaunch {
    private static let environment = ProcessInfo.processInfo.environment
    private static let name = "captures"

    /// Les tests unitaires ont leurs propres conteneurs : l'application reste vide derrière eux.
    static var hostsUnitTests: Bool { environment["XCTestConfigurationFilePath"] != nil }

    @MainActor
    static func container() -> AppContainer? {
        guard let path = environment["PANEL_FIXTURES"], let fixtures = try? Data(contentsOf: URL(filePath: path)) else {
            return nil
        }
        let changes = environment["PANEL_CHANGES"].flatMap { try? JSONSerialization.jsonObject(with: Data($0.utf8)) }
        let network = environment["PANEL_NETWORK"]
        guard let panel = try? FakePanel(
            fixtures: fixtures,
            changes: changes as? [String: Any] ?? [:],
            offline: network == "none",
            held: environment["PANEL_HELD"]
        ) else { return nil }
        UIView.setAnimationsEnabled(false)
        PanelClock.source = panel.recordedAt
        PageRequest.shared.url = environment["PANEL_PAGE"]
        // Chaque écran part d'un appareil neuf.
        try? FileManager.default.removeItem(at: .applicationSupportDirectory.appending(path: "\(name)-responses"))
        let defaults = UserDefaults(suiteName: name)!
        defaults.removePersistentDomain(forName: name)
        let container = AppContainer(
            origin: FakePanel.origin, transport: panel, name: name, defaults: defaults, watchesNetwork: false
        )
        if network == "lost" {
            Task {
                try? await Task.sleep(for: .seconds(2))
                await panel.setOffline(true)
                container.connectivity.report(offline: true, savedAt: PanelClock.millis())
            }
        }
        return container
    }
}
#endif
