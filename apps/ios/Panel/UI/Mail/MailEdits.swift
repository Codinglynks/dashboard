import Foundation
import Observation

/// Changements faits en lisant un message, visibles tout de suite dans la liste. Un dossier relu depuis le serveur
/// efface les siens.
@MainActor
@Observable
final class MailEdits {
    static let shared = MailEdits()

    private var unread: [String: Bool] = [:]
    private var removed: Set<String> = []

    /// Change quand les listes sont à relire.
    private(set) var version = 0
    /// Mails envoyés : la conversation ouverte ajoute la réponse.
    private(set) var sent = 0

    func isUnread(_ id: String, known: Bool) -> Bool { unread[id] ?? known }

    func isRemoved(_ folder: String, _ id: String) -> Bool { removed.contains("\(folder)/\(id)") }

    func setUnread(_ id: String, _ value: Bool) {
        unread[id] = value
    }

    func remove(_ folder: String, _ id: String) {
        removed.insert("\(folder)/\(id)")
        reloadLists()
    }

    func reloadLists() {
        version += 1
    }

    func markSent() {
        sent += 1
        reloadLists()
    }

    func settle(_ folder: String) {
        removed = removed.filter { !$0.hasPrefix("\(folder)/") }
        unread = [:]
    }
}

/// Dossier d'une boîte : libellé de Gmail, ou dossier et classeur de l'école.
struct MailFolder: Hashable, Identifiable, Sendable {
    let id: String
    let name: String
    let icon: String
}

extension MailFolder {
    init(_ label: MailLabel) {
        let icon = switch label.kind {
        case "inbox": "tray"
        case "sent": "paperplane"
        case "archive": "archivebox"
        case "trash": "trash"
        default: "folder"
        }
        self.init(id: label.id, name: label.name, icon: icon)
    }
}

extension PanelApi {
    func modifyThread(_ thread: String, _ change: LabelChange, message: String? = nil) async throws {
        var body: [String: JSON] = [
            "add": .array(change.add.map(JSON.string)), "remove": .array(change.remove.map(JSON.string)),
        ]
        if let message { body["messageId"] = .string(message) }
        try await post("/api/gmail/threads/\(encode(thread))/modify", .object(body))
    }
}

/// Le texte contient-il ce qui est cherché, sans tenir compte des accents ni des majuscules ?
func mailMatches(_ text: String, _ search: String) -> Bool {
    let query = searchable(search.trimmed)
    return query.isEmpty || searchable(text).contains(query)
}
