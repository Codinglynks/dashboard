import Foundation

/// Contenu d'une alerte (`PushMessage` de packages/shared/src/push.ts).
nonisolated struct PushMessage: Equatable, Sendable {
    let title: String
    let body: String
    let url: String
    let tag: String?

    private struct Source: Decodable {
        let title: String
        let body: String?
        let url: String?
        let tag: String?
    }

    /// Nil si le contenu est illisible.
    static func parse(_ json: String) -> PushMessage? {
        guard let source = try? JSONDecoder().decode(Source.self, from: Data(json.utf8)),
              !source.title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        else { return nil }
        return PushMessage(
            title: source.title,
            body: source.body ?? "",
            url: source.url ?? "/",
            tag: source.tag.flatMap { $0.isEmpty ? nil : $0 }
        )
    }
}
