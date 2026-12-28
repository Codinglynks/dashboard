import Foundation

/// Données d'essai de l'application Android, lues telles quelles : une seule source pour les deux applications.
enum TestData {
    static let fixtures = load("fixtures")
    static let golden = load("golden")

    private static func load(_ name: String) -> Data {
        let url = Bundle(for: Marker.self).url(forResource: name, withExtension: "json")!
        return try! Data(contentsOf: url)
    }

    private final class Marker {}
}
