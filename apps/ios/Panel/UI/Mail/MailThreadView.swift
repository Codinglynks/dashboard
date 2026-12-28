import SwiftUI

struct MailThreadView: View {
    @Environment(Navigator.self) private var navigator
    private let id: String
    private let label: String

    init(id: String, label: String) {
        self.id = id
        self.label = label
    }

    var body: some View {
        ThreadReader(threadId: id, label: label) {
            // Page déjà quittée : il n'y a plus rien à fermer.
            if navigator.paths[navigator.tab]?.last == .mailThread(id, label: label) { navigator.back() }
        }
        .navigationTitle("Conversation")
        .navigationBarTitleDisplayMode(.inline)
    }
}

private struct MailTask: Decodable, Sendable {
    let task: PlannerTask
    @Or<IsTrue> var created: Bool = true
}

/// Conversation Gmail : une carte par message, le dernier et les non lus dépliés.
struct ThreadReader: View {
    @Environment(AppContainer.self) private var container
    @Environment(Navigator.self) private var navigator
    @Environment(Notifier.self) private var notifier
    @Environment(\.linked) private var linked
    @Environment(\.horizontalSizeClass) private var sizeClass
    let threadId: String
    /// Libellé d'où vient la conversation.
    let label: String
    let onClose: () -> Void

    @State private var loader = Loader<MailThreadDetail>()
    /// Dossiers et réponse attendue : ceux de la liste d'où vient la conversation.
    @State private var mailbox = Loader<Mailbox>()
    @State private var toggled: [String: Bool] = [:]
    @State private var asking: MailPermission?
    @State private var isMoving = false

    private var edits: MailEdits { .shared }
    private var google: GoogleStatus { linked.google }
    private var folder: MailLabel? { mailbox.data?.labels.first { $0.id == label } }
    private var listPath: String { "/api/gmail/threads?label=\(encode(label))" }

    var body: some View {
        page
            .showsActivity(loader.isUpdating)
            .toolbar { if let thread = loader.data { actions(thread) } }
            .readerBars(sizeClass)
            .explainsPermission($asking)
            .sheet(isPresented: $isMoving) {
                MoveSheet(current: label, load: { try await folders() }) { folder in
                    change(moveChange(self.folder, folder.id), "Conversation déplacée.")
                }
            }
            .loads(loader) {
                try await container.api.get("/api/gmail/threads/\(encode(threadId))?label=\(encode(label))")
            }
            .loads(mailbox) { try await container.api.get(listPath) }
            .onChange(of: loader.data, initial: true) { _, thread in
                if let thread { markRead(thread) }
            }
            // Réponse envoyée depuis cette page : elle s'ajoute à la conversation.
            .onChange(of: edits.sent) { Task { await loader.reload() } }
    }

    private var page: some View {
        ReaderPage {
            if let thread = loader.data {
                content(thread)
            } else if let error = loader.error {
                ErrorView(error: error) { await loader.reload() }
            } else {
                MailPlaceholder()
            }
        }
    }

    // MARK: - Messages

    @ViewBuilder private func content(_ thread: MailThreadDetail) -> some View {
        let isAlone = thread.messages.count == 1
        let files = thread.messages.flatMap { message in message.attachments.map { (message: message.id, file: $0) } }
        MailSubject(thread.subject)
        ForEach(thread.messages) { message in
            let isOpen = toggled[message.id] ?? (isAlone || message.unread || message.id == thread.messages.last?.id)
            MessageCard(message: message, isOpen: isOpen, onToggle: isAlone ? nil : { toggled[message.id] = !isOpen })
        }
        MailFiles(count: files.count) { index in
            let item = files[index]
            FileRow(
                path: "/api/gmail/messages/\(encode(item.message))/attachments/\(encode(item.file.partId))",
                name: item.file.name,
                detail: fileSize(item.file.size)
            )
        }
    }

    /// Une conversation ouverte est lue ; sans l'autorisation, à l'écran seulement.
    private func markRead(_ thread: MailThreadDetail) {
        edits.setUnread(threadId, false)
        guard google.features.modify, thread.messages.contains(where: \.unread) else { return }
        Task {
            await quietly { try await container.api.modifyThread(threadId, LabelChange(remove: [gmailUnread])) }
        }
    }

    // MARK: - Barre

    @ToolbarContentBuilder private func actions(_ thread: MailThreadDetail) -> some ToolbarContent {
        ToolbarItemGroup(placement: .reader(sizeClass)) {
            placeButton(thread)
            if label != gmailTrash {
                Button("Supprimer", systemImage: "trash") {
                    change(LabelChange(add: [gmailTrash]), "Conversation mise à la corbeille.")
                }
            }
            Button("Créer une tâche", systemImage: "checklist") { createTask(thread) }
            moreMenu(thread)
        }
        ToolbarSpacer(sizeClass == .compact ? .flexible : .fixed, placement: .reader(sizeClass))
        ToolbarItem(placement: .reader(sizeClass)) {
            Button("Répondre", systemImage: "arrowshape.turn.up.left") { reply(thread) }
        }
    }

    @ViewBuilder private func placeButton(_ thread: MailThreadDetail) -> some View {
        if label == gmailTrash {
            Button("Restaurer", systemImage: "tray.and.arrow.up") {
                change(moveChange(folder, gmailInbox), "Conversation restaurée.")
            }
        } else if thread.labelIds.contains(gmailInbox) {
            Button("Archiver", systemImage: "archivebox") {
                change(LabelChange(remove: [gmailInbox]), "Conversation archivée.")
            }
        } else {
            Button("Désarchiver", systemImage: "tray.and.arrow.up") {
                change(LabelChange(add: [gmailInbox]), "Conversation désarchivée.")
            }
        }
    }

    private func moreMenu(_ thread: MailThreadDetail) -> some View {
        Menu("Autres actions", systemImage: "ellipsis") {
            Button("Marquer comme non lu", systemImage: "envelope.badge") { markUnread(thread) }
            Button("Changer de dossier", systemImage: "folder") {
                if can(.modify) { isMoving = true }
            }
            if let listed = mailbox.data?.list.threads.first(where: { $0.id == threadId }) { replyChoice(listed) }
            Button("Imprimer", systemImage: "printer") {
                let html = thread.messages.map(\.html).joined(separator: "<hr>")
                MailPrinter.print(html, title: thread.subject ?? "Mail", container)
            }
        }
    }

    @ViewBuilder private func replyChoice(_ listed: MailThread) -> some View {
        if listed.replyDismissed {
            Button("Remettre à répondre", systemImage: "arrowshape.turn.up.left") { expectReply(true) }
        } else if listed.reply != nil {
            Button("Pas de réponse à donner", systemImage: "arrowshape.turn.up.left") { expectReply(false) }
        }
    }

    // MARK: - Actions

    /// Faux : l'autorisation manque, et l'explication s'ouvre.
    private func can(_ permission: MailPermission) -> Bool {
        let isAllowed = google.allows(permission)
        if !isAllowed { asking = permission }
        return isAllowed
    }

    private func received(_ thread: MailThreadDetail) -> MailMessage? {
        thread.messages.last { !$0.sent } ?? thread.messages.last
    }

    private func reply(_ thread: MailThreadDetail) {
        guard let last = thread.messages.last else { return }
        guard can(.send) else { return }
        let address = last.sent ? firstAddress(last.to) : last.replyTo
        navigator.draft = .mail(to: address ?? "", subject: replySubject(thread.subject), replyTo: last.id)
    }

    private func change(_ change: LabelChange, _ done: String) {
        guard can(.modify) else { return }
        notifier.run {
            try await container.api.modifyThread(threadId, change)
            edits.remove(label, threadId)
            onClose()
            notifier.show(done)
        }
    }

    private func markUnread(_ thread: MailThreadDetail) {
        guard can(.modify) else { return }
        notifier.run {
            let message = received(thread)?.id
            try await container.api.modifyThread(threadId, LabelChange(add: [gmailUnread]), message: message)
            edits.setUnread(threadId, true)
            onClose()
        }
    }

    private func createTask(_ thread: MailThreadDetail) {
        guard let message = received(thread) else { return }
        notifier.run {
            let result: MailTask = try await container.api.post("/api/gmail/messages/\(encode(message.id))/task")
            container.planner.apply(result.task)
            let done = result.created ? "Tâche créée." : "Une tâche existe déjà pour ce mail."
            notifier.show(done, icon: "checkmark.circle.fill")
        }
    }

    private func expectReply(_ isNeeded: Bool) {
        notifier.run {
            try await container.api.post("/api/gmail/threads/\(encode(threadId))/reply", ["needed": .bool(isNeeded)])
            notifier.show(isNeeded ? "Mail de nouveau à répondre." : "Mail retiré des mails à répondre.")
            await mailbox.reload()
            edits.reloadLists()
        }
    }

    private func folders() async throws -> [MailFolder] {
        var labels = mailbox.data?.labels ?? []
        if labels.isEmpty { labels = try await container.api.get(listPath, as: Mailbox.self).labels }
        return labels.filter { $0.kind == "inbox" || $0.kind == "user" }.map { MailFolder($0) }
    }
}

private func fileSize(_ bytes: Int) -> String? {
    if bytes <= 0 { return nil }
    if bytes < 1_000_000 { return "\(max(1, bytes / 1000)) ko" }
    return String(format: "%.1f Mo", locale: french, Double(bytes) / 1_000_000)
}

private struct MessageCard: View {
    @Environment(AppContainer.self) private var container
    let message: MailMessage
    let isOpen: Bool
    /// Nil pour un message seul, toujours déplié.
    let onToggle: (() -> Void)?

    private var author: some View {
        let name = message.fromName ?? message.fromAddr ?? "Expéditeur inconnu"
        let date = message.date.map { fmtDateTime($0, container.planner.state.zone) } ?? ""
        return MailAuthor(name, date: date)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let onToggle {
                Button {
                    withAnimation { onToggle() }
                } label: {
                    HStack {
                        author
                        Image(systemName: "chevron.down")
                            .font(.footnote.weight(.semibold))
                            .foregroundStyle(.tertiary)
                            .rotationEffect(.degrees(isOpen ? 180 : 0))
                            .accessibilityHidden(true)
                    }
                    .padding(16)
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityValue(isOpen ? "Déplié" : "Replié")
            } else {
                author.padding(16)
            }
            if isOpen { MailHtml(message.html).padding([.horizontal, .bottom], 16) }
        }
        .mailCard()
    }
}
