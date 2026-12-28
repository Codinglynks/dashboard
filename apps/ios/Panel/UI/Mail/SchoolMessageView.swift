import SwiftUI

struct SchoolMessageView: View {
    @Environment(Navigator.self) private var navigator
    private let id: Int
    private let folder: String
    private let sent: Bool

    init(id: Int, folder: String, sent: Bool) {
        self.id = id
        self.folder = folder
        self.sent = sent
    }

    var body: some View {
        SchoolMessageReader(messageId: id, folder: folder, isMine: sent) {
            // Page déjà quittée : il n'y a plus rien à fermer.
            if navigator.paths[navigator.tab]?.last == .message(id, folder: folder, sent: sent) { navigator.back() }
        }
        .navigationTitle("Message")
        .navigationBarTitleDisplayMode(.inline)
    }
}

/// Message ouvert : en pleine page, ou à côté de la liste.
struct SchoolMessageReader: View {
    @Environment(AppContainer.self) private var container
    @Environment(Navigator.self) private var navigator
    @Environment(Notifier.self) private var notifier
    @Environment(\.linked) private var linked
    @Environment(\.horizontalSizeClass) private var sizeClass
    let messageId: Int
    let folder: String
    /// Ni « Envoyés », ni « Brouillons » n'ont de réponse : l'expéditeur est l'utilisateur.
    let isMine: Bool
    let onClose: () -> Void

    @State private var loader = Loader<SchoolMessage>()
    @State private var isMoving = false

    private var edits: MailEdits { .shared }
    /// Un message y revient en quittant son classeur.
    private var inbox: MailFolder { MailFolder(id: "0", name: "Boîte de réception", icon: "tray") }

    var body: some View {
        page
            .showsActivity(loader.isUpdating)
            .toolbar {
                if let message = loader.data, linked.source != .pronote { actions(message) }
            }
            .readerBars(linked.source == .pronote ? .regular : sizeClass)
            .sheet(isPresented: $isMoving) {
                let current = folder == SchoolFolder.received ? inbox.id : folder
                MoveSheet(current: current, load: { try await folders() }) { move(to: $0) }
            }
            .loads(loader) { try await container.school.message(messageId, sent: isMine) }
    }

    private var page: some View {
        ReaderPage {
            if let message = loader.data {
                content(message)
            } else if let error = loader.error {
                SchoolFailure(error: error) { await loader.reload() }
            } else {
                MailPlaceholder()
            }
        }
    }

    @ViewBuilder private func content(_ message: SchoolMessage) -> some View {
        let author = message.author(sentByUser: isMine)
        let person = isMine ? String(author.dropFirst("À : ".count)) : author
        MailSubject(capitalized(message.subject))
        VStack(alignment: .leading, spacing: 16) {
            MailAuthor(author.ifBlank("Expéditeur inconnu"), date: fmtSchoolDateTime(message.date), person: person)
            SchoolText(message.content)
        }
        .padding(16)
        .mailCard()
        MailFiles(count: message.files.count) { SchoolFileRow(file: message.files[$0]) }
    }

    // MARK: - Barre

    @ToolbarContentBuilder private func actions(_ message: SchoolMessage) -> some ToolbarContent {
        ToolbarItemGroup(placement: .reader(sizeClass)) {
            if let action = SchoolMessageAction.of(folder) {
                Button(action.label, systemImage: action.icon) { change(action) }
            }
            if !isMine {
                if folder != SchoolFolder.archived {
                    Button("Changer de dossier", systemImage: "folder") { isMoving = true }
                }
                Button("Marquer comme non lu", systemImage: "envelope.badge", action: markUnread)
            }
            Button("Imprimer", systemImage: "printer") {
                MailPrinter.print(
                    decodeSchoolHtml(message.content), title: message.subject.ifBlank("Message"), container
                )
            }
        }
        if !isMine {
            ToolbarSpacer(sizeClass == .compact ? .flexible : .fixed, placement: .reader(sizeClass))
            ToolbarItem(placement: .reader(sizeClass)) {
                Button("Répondre", systemImage: "arrowshape.turn.up.left") { reply(to: message) }
            }
        }
    }

    // MARK: - Actions

    private func reply(to message: SchoolMessage) {
        let person = message.from.map { Recipient(type: $0.role, id: $0.id, name: $0.label) }
        navigator.draft = .message(subject: replySubject(message.subject), to: person, isReply: true)
    }

    private func change(_ action: SchoolMessageAction) {
        notifier.run {
            try await container.school.changeMessages(action.id, [messageId])
            edits.remove(folder, "\(messageId)")
            onClose()
            notifier.show(action.done)
        }
    }

    private func markUnread() {
        notifier.run {
            try await container.school.changeMessages("unread", [messageId])
            edits.setUnread("\(messageId)", true)
            onClose()
        }
    }

    private func move(to target: MailFolder) {
        notifier.run {
            try await container.school.moveMessages([messageId], to: Int(target.id) ?? 0)
            edits.remove(folder, "\(messageId)")
            onClose()
            notifier.show("Message déplacé dans « \(target.name) ».")
        }
    }

    /// Boîte de réception et classeurs de l'élève.
    private func folders() async throws -> [MailFolder] {
        let binders = try await container.school.messages(SchoolFolder.received).classeurs
        return [inbox] + binders.map { MailFolder(id: "\($0.id)", name: capitalized($0.libelle), icon: "folder") }
    }
}
