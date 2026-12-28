import SwiftUI

/// Dossiers de la messagerie ; un classeur créé par l'élève est désigné par son numéro.
enum SchoolFolder {
    static let received = "received"
    static let sent = "sent"
    static let archived = "archived"
    static let draft = "draft"

    /// Pronote n'a que les deux premiers.
    static let all = [
        MailFolder(id: received, name: "Boîte de réception", icon: "tray"),
        MailFolder(id: sent, name: "Envoyés", icon: "paperplane"),
        MailFolder(id: archived, name: "Archivés", icon: "archivebox"),
        MailFolder(id: draft, name: "Brouillons", icon: "square.and.pencil"),
    ]

    /// « Envoyés » et « Brouillons » : l'expéditeur est l'utilisateur.
    static func isMine(_ folder: String) -> Bool { folder == sent || folder == draft }
}

/// Rangement proposé pour un message, selon son dossier.
struct SchoolMessageAction {
    /// Nom de l'action pour l'API.
    let id: String
    let label: String
    let icon: String
    let done: String

    static func of(_ folder: String) -> SchoolMessageAction? {
        switch folder {
        case SchoolFolder.sent:
            return nil
        case SchoolFolder.archived:
            return SchoolMessageAction(
                id: "unarchive", label: "Désarchiver", icon: "tray.and.arrow.up", done: "Message désarchivé."
            )
        case SchoolFolder.draft:
            return SchoolMessageAction(id: "delete", label: "Supprimer", icon: "trash", done: "Brouillon supprimé.")
        default:
            return SchoolMessageAction(id: "archive", label: "Archiver", icon: "archivebox", done: "Message archivé.")
        }
    }
}

extension SchoolMessages {
    func of(_ folder: String) -> [SchoolMessage] {
        switch folder {
        case SchoolFolder.sent: messages.sent
        case SchoolFolder.archived: messages.archived
        case SchoolFolder.draft: messages.draft
        default: messages.received
        }
    }
}

extension SchoolMessage {
    func author(sentByUser: Bool) -> String {
        guard sentByUser else { return from?.label ?? "" }
        let people = to.map(\.label).joined(separator: ", ")
        return "À : \(people.ifBlank("—"))"
    }
}

struct SchoolMessagesView: View {
    @Environment(Navigator.self) private var navigator
    @Environment(\.linked) private var linked
    @State private var folder = SchoolFolder.received
    @State private var selected: Int?

    init() {}

    var body: some View {
        if linked.school.linked {
            panes
        } else {
            SchoolLinkPrompt("vos messages").navigationTitle("Messagerie")
        }
    }

    private var panes: some View {
        let isMine = SchoolFolder.isMine(folder)
        return MailPanes(hasSelection: selected != nil) { isWide in
            FolderPane(
                folder: $folder, selected: isWide ? selected : nil, isWide: isWide, onClose: { close($0) }
            ) { message in
                if isWide {
                    selected = message
                } else {
                    navigator.open(.message(message, folder: folder, sent: isMine))
                }
            }
        } reader: {
            if let message = selected {
                SchoolMessageReader(messageId: message, folder: folder, isMine: isMine) { close(message) }.id(message)
            }
        }
        .onChange(of: folder) { selected = nil }
    }

    private func close(_ message: Int) {
        if selected == message { selected = nil }
    }
}

private struct FolderPane: View {
    private struct Key: Hashable, Sendable {
        let folder: String
        let isReady: Bool
    }

    @Environment(AppContainer.self) private var container
    @Environment(Navigator.self) private var navigator
    @Environment(Notifier.self) private var notifier
    @Environment(\.linked) private var linked
    @Binding var folder: String
    let selected: Int?
    let isWide: Bool
    /// Message rangé depuis la liste.
    let onClose: (Int) -> Void
    let onOpen: (Int) -> Void

    @State private var loader = Loader<SchoolMessages>()
    @State private var binders: [MessageFolder] = []
    @State private var search = ""
    @State private var naming: FolderNaming?
    @State private var confirmation: Confirmation?

    private var edits: MailEdits { .shared }
    /// Pronote : lecture seule, ni classeurs ni archivage.
    private var isReadOnly: Bool { linked.source == .pronote }
    private var isMine: Bool { SchoolFolder.isMine(folder) }
    private var binder: MessageFolder? { binders.first { "\($0.id)" == folder } }

    private var folders: [MailFolder] {
        if isReadOnly { return Array(SchoolFolder.all.prefix(2)) }
        return SchoolFolder.all + binders.map {
            MailFolder(id: "\($0.id)", name: capitalized($0.libelle), icon: "folder")
        }
    }

    private var messages: [SchoolMessage] {
        (loader.data?.of(folder) ?? []).filter { message in
            let people = ([message.from].compactMap(\.self) + message.to).map(\.label).joined(separator: " ")
            return !edits.isRemoved(folder, "\(message.id)") && mailMatches("\(message.subject) \(people)", search)
        }
    }

    var body: some View {
        list
            .toolbar { buttons }
            .confirms($confirmation)
            .namesFolder($naming) { Task { await loader.reload() } }
            .loads(loader, key: Key(folder: folder, isReady: linked.schoolReady)) {
                let binder = Int(folder)
                return try await container.school.messages(
                    binder == nil ? folder : SchoolFolder.received, classeur: binder ?? 0
                )
            }
            .onChange(of: loader.data, initial: true) { _, data in
                guard let data else { return }
                binders = data.classeurs
                edits.settle(folder)
            }
            .onChange(of: edits.version) { Task { await loader.reload() } }
    }

    private var list: some View {
        List {
            if loader.data != nil || loader.error?.isSchoolReauth != true { SchoolReconnect() }
            Section(folders.first { $0.id == folder }?.name ?? "") {
                if loader.data != nil {
                    if messages.isEmpty {
                        MessageView(
                            icon: search.isBlank ? "tray" : "magnifyingglass",
                            title: search.isBlank ? "Ce dossier est vide" : "Aucun message trouvé"
                        )
                    }
                    ForEach(messages) { row($0) }
                } else if let error = loader.error {
                    SchoolFailure(error: error) { await loader.reload() }
                } else {
                    SkeletonRows()
                }
            }
        }
        .listStyle(.plain)
        .searchable(text: $search, prompt: "Rechercher")
        .refreshable { await loader.reload() }
        .navigationTitle("Messagerie")
        .navigationSubtitle(linked.source.label)
        .navigationBarTitleDisplayMode(isWide ? .inline : .automatic)
        .showsActivity(loader.isUpdating)
    }

    // MARK: - Barre

    @ToolbarContentBuilder private var buttons: some ToolbarContent {
        ToolbarItemGroup(placement: .topBarTrailing) {
            FolderMenu(folders: folders, selection: $folder)
            if !isReadOnly {
                manageMenu
                Button("Nouveau message", systemImage: "square.and.pencil") { navigator.draft = .message() }
            }
        }
    }

    private var manageMenu: some View {
        Menu("Gérer les dossiers", systemImage: "ellipsis") {
            Button("Nouveau dossier", systemImage: "folder.badge.plus") { naming = FolderNaming() }
            if let binder {
                Button("Renommer « \(binder.libelle) »", systemImage: "pencil") {
                    naming = FolderNaming(folder: binder)
                }
                Button("Supprimer « \(binder.libelle) »", systemImage: "trash", role: .destructive) {
                    askDelete(binder)
                }
            }
        }
    }

    private func askDelete(_ binder: MessageFolder) {
        confirmation = Confirmation(
            title: "Supprimer le dossier", text: "« \(binder.libelle) » sera supprimé.", confirm: "Supprimer"
        ) {
            try await container.school.deleteFolder(binder.id)
            folder = SchoolFolder.received
        }
    }

    // MARK: - Messages

    private func row(_ message: SchoolMessage) -> some View {
        let key = "\(message.id)"
        let isUnread = !isMine && edits.isUnread(key, known: !message.read)
        let canMark = !isReadOnly && !isMine && !isUnread
        return MailRow(
            author: message.author(sentByUser: isMine),
            subject: capitalized(message.subject),
            date: fmtSchoolListDate(message.date, container.planner.state.zone),
            isUnread: isUnread,
            isSelected: message.id == selected,
            hasFiles: !message.files.isEmpty
        ) {
            edits.setUnread(key, false)
            onOpen(message.id)
        }
        .swipeActions(edge: .trailing) { tidyButton(message) }
        .swipeActions(edge: .leading) { if canMark { unreadButton(message) } }
        .contextMenu {
            if canMark { unreadButton(message) }
            tidyButton(message)
        }
    }

    @ViewBuilder private func tidyButton(_ message: SchoolMessage) -> some View {
        if !isReadOnly, let action = SchoolMessageAction.of(folder) {
            Button(action.label, systemImage: action.icon) { change(message, action) }
                .tint(action.id == "delete" ? Color.red : Color.purple)
        }
    }

    private func change(_ message: SchoolMessage, _ action: SchoolMessageAction) {
        let folder = self.folder
        notifier.run {
            try await container.school.changeMessages(action.id, [message.id])
            edits.remove(folder, "\(message.id)")
            onClose(message.id)
            notifier.show(action.done)
        }
    }

    private func unreadButton(_ message: SchoolMessage) -> some View {
        Button("Marquer comme non lu", systemImage: "envelope.badge") {
            notifier.run {
                try await container.school.changeMessages("unread", [message.id])
                edits.setUnread("\(message.id)", true)
                onClose(message.id)
            }
        }
        .tint(.blue)
    }
}

// MARK: - Dossiers

/// Nouveau dossier, ou nouveau nom de `folder`.
private struct FolderNaming {
    var folder: MessageFolder?
}

extension View {
    fileprivate func namesFolder(_ naming: Binding<FolderNaming?>, onDone: @escaping () -> Void) -> some View {
        modifier(FolderNamer(value: naming, onDone: onDone))
    }
}

private struct FolderNamer: ViewModifier {
    @Environment(AppContainer.self) private var container
    @Environment(Notifier.self) private var notifier
    @Binding var value: FolderNaming?
    let onDone: () -> Void
    @State private var name = ""

    func body(content: Content) -> some View {
        content
            .onChange(of: value != nil) { if let value { name = value.folder?.libelle ?? "" } }
            .alert(
                value?.folder == nil ? "Nouveau dossier" : "Renommer le dossier",
                isPresented: Binding { value != nil } set: { if !$0 { value = nil } },
                presenting: value
            ) { naming in
                TextField("Nom du dossier", text: $name)
                Button("Enregistrer") { save(naming) }
                Button("Annuler", role: .cancel) {}
            }
    }

    private func save(_ naming: FolderNaming) {
        let name = String(name.trimmed.prefix(60))
        guard !name.isEmpty else { return }
        notifier.run {
            if let folder = naming.folder {
                try await container.school.renameFolder(folder.id, name)
            } else {
                _ = try await container.school.createFolder(name)
            }
            onDone()
        }
    }
}
