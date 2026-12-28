import Foundation
import Security

/// Secrets de l'application, dans le trousseau de cet appareil : ni sauvegardés, ni copiés sur un autre appareil.
struct Keychain: Sendable {
    let service: String
    /// Groupe partagé avec l'extension de notifications ; nil : l'application seule.
    var group: String?

    private func query(_ key: String?) -> [CFString: Any] {
        var query: [CFString: Any] = [kSecClass: kSecClassGenericPassword, kSecAttrService: service]
        if let group { query[kSecAttrAccessGroup] = group }
        if let key { query[kSecAttrAccount] = key }
        return query
    }

    func read(_ key: String) -> Data? {
        var query = query(key)
        query[kSecReturnData] = true
        query[kSecMatchLimit] = kSecMatchLimitOne
        var result: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess else { return nil }
        return result as? Data
    }

    @discardableResult
    func write(_ key: String, _ value: Data) -> Bool {
        // Lisible après le premier déverrouillage : une notification peut arriver l'écran verrouillé.
        let values: [CFString: Any] = [
            kSecValueData: value,
            kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]
        let status = SecItemUpdate(query(key) as CFDictionary, values as CFDictionary)
        guard status == errSecItemNotFound else { return status == errSecSuccess }
        let added = query(key).merging(values) { _, new in new }
        return SecItemAdd(added as CFDictionary, nil) == errSecSuccess
    }

    func remove(_ key: String) {
        SecItemDelete(query(key) as CFDictionary)
    }

    func removeAll() {
        SecItemDelete(query(nil) as CFDictionary)
    }
}
