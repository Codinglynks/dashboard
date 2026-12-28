import Foundation

struct PanelCookie: Codable, Equatable, Sendable {
    let name: String
    let value: String
    /// Millisecondes depuis 1970 ; nil : pas de fin annoncée.
    let expiresAt: Int?

    func isExpired(at now: Int) -> Bool { expiresAt.map { $0 <= now } ?? false }

    /// Cookies d'un en-tête `Set-Cookie`. iOS réunit plusieurs en-têtes en un seul, séparés par des virgules.
    static func parse(_ header: String, now: Int) -> [PanelCookie] {
        split(header).compactMap { text in
            let parts = text.split(separator: ";", omittingEmptySubsequences: false).map(\.trimmed)
            guard let pair = parts.first, let equals = pair.firstIndex(of: "="), equals != pair.startIndex else { return nil }
            return PanelCookie(
                name: String(pair[..<equals]),
                value: String(pair[pair.index(after: equals)...]),
                expiresAt: expiry(parts.dropFirst(), now: now)
            )
        }
    }

    /// Une virgule sépare deux cookies si elle est suivie d'un « nom= » ; celle d'une date ne l'est pas.
    private static func split(_ header: String) -> [String] {
        var cookies: [String] = []
        for part in header.split(separator: ",", omittingEmptySubsequences: false) {
            let start = part.drop(while: \.isWhitespace)
            let name = start.prefix { !"=; \t".contains($0) }
            let startsCookie = !name.isEmpty && start.dropFirst(name.count).first == "="
            if startsCookie || cookies.isEmpty {
                cookies.append(String(part))
            } else {
                cookies[cookies.count - 1] += "," + part
            }
        }
        return cookies
    }

    /// `Max-Age`, seule fin posée par l'API, devient une date : relu plus tard, il repartirait sinon de zéro.
    private static func expiry(_ attributes: some Sequence<String>, now: Int) -> Int? {
        for attribute in attributes {
            let pair = attribute.split(separator: "=", maxSplits: 1).map(\.trimmed)
            guard pair.count == 2, pair[0].lowercased() == "max-age", let seconds = Int(pair[1]) else { continue }
            return seconds <= 0 ? 0 : now + seconds * 1000
        }
        return nil
    }
}

/// Session de Panel, dans le trousseau de l'appareil.
@MainActor
final class PanelCookies {
    private static let key = "cookies"

    private let keychain: Keychain
    private var cookies: [String: PanelCookie] = [:]

    init(keychain: Keychain) {
        self.keychain = keychain
        let saved = keychain.read(Self.key).flatMap { try? JSONDecoder().decode([PanelCookie].self, from: $0) }
        for cookie in saved ?? [] { cookies[cookie.name] = cookie }
    }

    /// En-tête `Cookie` d'une requête ; nil sans session.
    var header: String? {
        let now = Date().millis
        let valid = cookies.values.filter { !$0.isExpired(at: now) }.sorted { $0.name < $1.name }
        return valid.isEmpty ? nil : valid.map { "\($0.name)=\($0.value)" }.joined(separator: "; ")
    }

    func save(_ response: HTTPURLResponse) {
        guard let header = response.value(forHTTPHeaderField: "Set-Cookie") else { return }
        let now = Date().millis
        let before = cookies
        for cookie in PanelCookie.parse(header, now: now) {
            cookies[cookie.name] = cookie.isExpired(at: now) ? nil : cookie
        }
        guard cookies != before else { return }
        let list = cookies.values.sorted { $0.name < $1.name }
        if let data = try? JSONEncoder().encode(list) { keychain.write(Self.key, data) }
    }

    func clear() {
        cookies = [:]
        keychain.remove(Self.key)
    }
}
