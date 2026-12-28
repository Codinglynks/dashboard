import SwiftUI

private struct GmailNotice {
    let title: String
    let text: String
    var action: String?
}

/// Ce qui empêche de lire les mails, et ce qu'il faut faire.
private func gmailNotice(_ google: GoogleStatus) -> GmailNotice? {
    if !google.enabled {
        return GmailNotice(
            title: "Google n’est pas configuré",
            text: "L’intégration Google (Gmail) n’est pas activée sur cette instance."
        )
    }
    if !google.gmailEnabled {
        return GmailNotice(title: "Gmail n’est pas disponible", text: "Gmail est désactivé sur cette instance.")
    }
    if !google.linked || !google.features.gmail {
        return GmailNotice(
            title: "Gmail n’est pas connecté",
            text: "Autorisez l’accès à Gmail dans les paramètres pour afficher vos mails ici.",
            action: "Connecter Gmail"
        )
    }
    if google.needsReauth {
        return GmailNotice(
            title: "Connexion Google expirée",
            text: "La connexion à Google a expiré : reconnectez-la dans les paramètres.",
            action: "Reconnecter Google"
        )
    }
    return nil
}

struct GmailView: View {
    @Environment(Navigator.self) private var navigator
    @Environment(\.linked) private var linked
    @State private var label = gmailInbox
    @State private var selected: String?

    init() {}

    var body: some View {
        if let notice = gmailNotice(linked.google) {
            MessageView(icon: "envelope", title: notice.title, text: notice.text, action: notice.action) {
                navigator.open(.settingsSection("connexions"))
            }
            .navigationTitle("Gmail")
        } else {
            panes
        }
    }

    private var panes: some View {
        MailPanes(hasSelection: selected != nil) { isWide in
            ThreadList(
                label: $label, selected: isWide ? selected : nil, isWide: isWide, onClose: { close($0) }
            ) { thread in
                if isWide { selected = thread } else { navigator.open(.mailThread(thread, label: label)) }
            }
        } reader: {
            if let thread = selected {
                ThreadReader(threadId: thread, label: label) { close(thread) }.id(thread)
            }
        }
        .onChange(of: label) { selected = nil }
    }

    private func close(_ thread: String) {
        if selected == thread { selected = nil }
    }
}

private struct ThreadList: View {
    @Environment(AppContainer.self) private var container
    @Environment(Navigator.self) private var navigator
    @Environment(Notifier.self) private var notifier
    @Environment(\.linked) private var linked
    @Binding var label: String
    let selected: String?
    let isWide: Bool
    /// Conversation rangée depuis la liste.
    let onClose: (String) -> Void
    let onOpen: (String) -> Void

    @State private var loader = Loader<Mailbox>()
    @State private var labels: [MailLabel] = []
    @State private var search = ""
    @State private var asking: MailPermission?

    private var edits: MailEdits { .shared }
    private var google: GoogleStatus { linked.google }

    private var folders: [MailFolder] {
        let inbox = MailLabel(id: gmailInbox, name: "Boîte de réception", kind: "inbox")
        return (labels.isEmpty ? [inbox] : labels).map { MailFolder($0) }
    }

    private var threads: [MailThread] {
        (loader.data?.list.threads ?? []).filter { thread in
            !edits.isRemoved(label, thread.id) && mailMatches("\(thread.author ?? "") \(thread.subject ?? "")", search)
        }
    }

    var body: some View {
        list
            .toolbar {
                ToolbarItemGroup(placement: .topBarTrailing) {
                    FolderMenu(folders: folders, selection: $label)
                    Button("Nouveau mail", systemImage: "square.and.pencil", action: compose)
                }
            }
            .explainsPermission($asking)
            .loads(loader, key: label) { try await container.api.get("/api/gmail/threads?label=\(encode(label))") }
            .onChange(of: loader.data, initial: true) { _, mailbox in
                guard let mailbox else { return }
                labels = mailbox.labels
                edits.settle(mailbox.list.label)
            }
            .onChange(of: edits.version) { Task { await loader.reload() } }
            .task(id: loader.data) { await analyze() }
    }

    private var list: some View {
        List {
            if loader.data?.list.lastStatus == "error" { Notice("La dernière synchronisation a échoué.") }
            Section(folders.first { $0.id == label }?.name ?? "") {
                LoaderContent(loader) { _ in
                    if threads.isEmpty {
                        MessageView(
                            icon: search.isBlank ? "tray" : "magnifyingglass",
                            title: search.isBlank ? "Ce dossier est vide" : "Aucun mail trouvé"
                        )
                    }
                    ForEach(threads) { row($0) }
                }
            }
        }
        .listStyle(.plain)
        .searchable(text: $search, prompt: "Rechercher")
        .refreshable { await synchronize() }
        .navigationTitle("Gmail")
        .navigationSubtitle(google.email ?? "")
        .navigationBarTitleDisplayMode(isWide ? .inline : .automatic)
        .showsActivity(loader.isUpdating)
    }

    // MARK: - Conversations

    private func row(_ thread: MailThread) -> some View {
        let zone = container.planner.state.zone
        let details = thread.reply.map { replyDetails($0, zone) }
        let isUnread = edits.isUnread(thread.id, known: thread.unread)
        return MailRow(
            author: thread.author ?? "",
            subject: thread.subject ?? "",
            date: thread.date.map { fmtListDate($0, zone) } ?? "",
            isUnread: isUnread,
            isSelected: thread.id == selected,
            hasFiles: thread.hasAttachments,
            count: thread.messageCount,
            badge: details.map { ["À répondre", $0.text].filter { !$0.isBlank }.joined(separator: " • ") },
            isUrgent: details?.isSoon == true
        ) { onOpen(thread.id) }
            .swipeActions(edge: .trailing) { tidyButtons(thread) }
            .swipeActions(edge: .leading) { if !isUnread { unreadButton(thread) } }
            .contextMenu {
                if !isUnread { unreadButton(thread) }
                tidyButtons(thread)
            }
    }

    @ViewBuilder private func tidyButtons(_ thread: MailThread) -> some View {
        if label == gmailInbox {
            Button("Archiver", systemImage: "archivebox") {
                change(thread, LabelChange(remove: [gmailInbox]), "Conversation archivée.")
            }
            .tint(.purple)
        }
        if label != gmailTrash {
            Button("Supprimer", systemImage: "trash") {
                change(thread, LabelChange(add: [gmailTrash]), "Conversation mise à la corbeille.")
            }
            .tint(.red)
        }
    }

    private func unreadButton(_ thread: MailThread) -> some View {
        Button("Marquer comme non lu", systemImage: "envelope.badge") {
            guard can(.modify) else { return }
            notifier.run {
                try await container.api.modifyThread(
                    thread.id, LabelChange(add: [gmailUnread]), message: thread.lastMessageId
                )
                edits.setUnread(thread.id, true)
                onClose(thread.id)
            }
        }
        .tint(.blue)
    }

    private func change(_ thread: MailThread, _ change: LabelChange, _ done: String) {
        guard can(.modify) else { return }
        let folder = label
        notifier.run {
            try await container.api.modifyThread(thread.id, change)
            edits.remove(folder, thread.id)
            onClose(thread.id)
            notifier.show(done)
        }
    }

    // MARK: - Actions

    /// Faux : l'autorisation manque, et l'explication s'ouvre.
    private func can(_ permission: MailPermission) -> Bool {
        let isAllowed = google.allows(permission)
        if !isAllowed { asking = permission }
        return isAllowed
    }

    private func compose() {
        if can(.send) { navigator.draft = .mail() }
    }

    /// Relit Google directement, sans passer par le cache du serveur ni celui de l'appareil.
    private func synchronize() async {
        do {
            let mailbox: Mailbox = try await container.api.post("/api/gmail/sync", ["label": .string(label)])
            if mailbox.list.label == label { loader.data = mailbox }
        } catch is CancellationError {
            // Page quittée en cours de route : rien à dire.
        } catch {
            notifier.show(error.userMessage, icon: "exclamationmark.circle.fill")
        }
    }

    /// L'IA reliée analyse les mails par petits groupes ; la liste est remplacée après chacun.
    private func analyze() async {
        guard loader.data?.list.analysisPending == true else { return }
        await quietly {
            let next: Mailbox = try await container.api.post("/api/gmail/replies/analyze")
            if next.list.label == label { loader.data = next }
        }
    }
}
