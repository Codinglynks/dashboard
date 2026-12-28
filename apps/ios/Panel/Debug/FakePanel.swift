#if DEBUG
import Foundation

/// API factice des tests et des captures : les réponses enregistrées de `fixtures.json`, sans aucun réseau.
actor FakePanel: Transport {
    static let origin = "https://panel.test"

    private struct Answer {
        let status: Int
        let body: Data
    }

    private var recorded: [String: Answer] = [:]
    private var changes: [String: Data] = [:]
    /// Heure à laquelle les réponses ont été enregistrées.
    nonisolated let recordedAt: Date
    var isOffline = false
    /// Adresses qui ne répondent jamais : écrans en cours de chargement.
    private var held: String?
    /// Lectures sans réponse enregistrée.
    private(set) var missing: [String] = []

    /// `changes` : réponses remplacées (JSON), par requête (« GET /api/tasks »).
    init(fixtures: Data, changes: String? = nil, offline: Bool = false, held: String? = nil) throws {
        let root = try JSONSerialization.jsonObject(with: fixtures) as? [String: Any] ?? [:]
        recordedAt = instantOf(root["recordedAt"] as? String ?? "")
        for (key, value) in root["responses"] as? [String: [String: Any]] ?? [:] {
            recorded[key] = Answer(status: value["status"] as? Int ?? 200, body: Self.data(value["body"]))
        }
        let replaced = try changes.map { try JSONSerialization.jsonObject(with: Data($0.utf8)) as? [String: Any] ?? [:] }
        self.changes = (replaced ?? [:]).mapValues { Self.data($0) }
        isOffline = offline
        self.held = held
    }

    func answer(_ request: String, _ json: String) {
        changes[request] = Data(json.utf8)
    }

    func setOffline(_ value: Bool) {
        isOffline = value
    }

    private static func data(_ value: Any?) -> Data {
        (try? JSONSerialization.data(withJSONObject: value ?? [:], options: .fragmentsAllowed)) ?? Data("{}".utf8)
    }

    func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        let url = request.url!
        let method = request.httpMethod ?? "GET"
        let path = url.path(percentEncoded: true)
        if let held, path.firstMatch(of: try Regex(held)) != nil { try await Task.sleep(for: .seconds(3600)) }
        if isOffline { throw URLError(.notConnectedToInternet) }
        let key = "\(method) \(path)\(url.query(percentEncoded: true).map { "?\($0)" } ?? "")"
        let bare = "\(method) \(path)"
        // Requête dont les paramètres dépendent de l'heure : la même adresse, sans eux.
        let answer = recorded[key] ?? recorded.filter { $0.key.prefix { $0 != "?" } == bare }.min { $0.key < $1.key }?.value
        if let body = changes[key] ?? changes[bare] { return respond(url, 200, body) }
        if let answer { return respond(url, answer.status, answer.body) }
        // Une écriture sans réponse enregistrée est simplement acceptée.
        if method != "GET" { return respond(url, 200, Data(#"{"ok":true}"#.utf8)) }
        missing.append(key)
        return respond(url, 404, Data("{}".utf8))
    }

    private func respond(_ url: URL, _ status: Int, _ body: Data) -> (Data, HTTPURLResponse) {
        let headers = ["Content-Type": "application/json"]
        return (body, HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers)!)
    }
}
#endif
