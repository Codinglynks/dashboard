import Foundation
@testable import Panel

/// Données d'essai de l'application Android, lues telles quelles : une seule source pour les deux applications.
enum TestData {
    static let fixtures = load("fixtures")
    static let golden = load("golden")

    /// Corps des réponses enregistrées, par requête (« GET /api/tasks »).
    static let responses: [String: Data] = {
        let root = try! JSONSerialization.jsonObject(with: fixtures) as! [String: Any]
        let answers = root["responses"] as! [String: [String: Any]]
        return answers.mapValues { try! JSONSerialization.data(withJSONObject: $0["body"]!, options: .fragmentsAllowed) }
    }()

    static func body<Value: Decodable>(_ path: String) throws -> Value {
        try JSONDecoder().decode(Value.self, from: responses["GET \(path)"] ?? Data())
    }

    private static func load(_ name: String) -> Data {
        let url = Bundle(for: Marker.self).url(forResource: name, withExtension: "json")!
        return try! Data(contentsOf: url)
    }

    private final class Marker {}
}
