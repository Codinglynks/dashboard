import Foundation

/// Clés de l'appareil, présentes seulement tant qu'il est abonné. Dans le trousseau, partagées avec l'extension de
/// notifications.
struct PushStore: Sendable {
    private static let key = "keys"
    private let keychain: Keychain

    init(service: String = "panel.push") {
        keychain = Keychain(
            service: service, group: Bundle.main.object(forInfoDictionaryKey: "PanelKeychainGroup") as? String
        )
    }

    var keys: PushKeys? {
        keychain.read(Self.key).flatMap { try? JSONDecoder().decode(PushKeys.self, from: $0) }
    }

    /// Faux si le trousseau a refusé.
    func save(_ keys: PushKeys) -> Bool {
        guard let data = try? JSONEncoder().encode(keys) else { return false }
        return keychain.write(Self.key, data)
    }

    func clear() {
        keychain.removeAll()
    }
}
