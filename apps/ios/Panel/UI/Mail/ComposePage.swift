import SwiftUI

/// Rédaction : « Envoyer » dans la barre, et une confirmation avant de perdre un texte commencé.
struct ComposePage<People: View>: View {
    private static var maxSubject: Int { 200 }

    @Environment(\.dismiss) private var dismiss
    @Environment(Notifier.self) private var notifier
    let title: String
    @Binding var subject: String
    let maxLength: Int
    let hasRecipient: Bool
    /// Une réponse a déjà son destinataire et son objet : le clavier s'ouvre sur le texte.
    let isReply: Bool
    /// Message affiché après l'envoi.
    let done: String
    let onSend: (_ subject: String, _ text: String) async throws -> Void
    @ViewBuilder let people: () -> People

    @State private var text = ""
    @State private var action = FormAction()
    @State private var confirmation: Confirmation?
    @FocusState private var isWriting: Bool

    private var isReady: Bool { hasRecipient && !subject.isBlank && !text.isBlank }

    var body: some View {
        SheetPage(title, canClose: false) {
            Form {
                FormError(action.error)
                people()
                Section { TextField("Objet", text: $subject) }
                Section {
                    TextField("Message", text: $text, axis: .vertical).lineLimit(10...).focused($isWriting)
                }
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Fermer", systemImage: "xmark", role: .close, action: leave)
                }
                ToolbarItem(placement: .confirmationAction) { sendButton }
            }
        }
        .onChange(of: subject) { subject = String(subject.prefix(Self.maxSubject)) }
        .onChange(of: text) { text = String(text.prefix(maxLength)) }
        .onAppear { if isReply { isWriting = true } }
        .interactiveDismissDisabled(!text.isBlank || action.isBusy)
        .confirms($confirmation)
    }

    @ViewBuilder private var sendButton: some View {
        if action.isBusy {
            ProgressView().accessibilityLabel("Envoyer, en cours")
        } else {
            Button("Envoyer", systemImage: "paperplane", action: send).disabled(!isReady)
        }
    }

    private func send() {
        action.run {
            try await onSend(subject.trimmed, text)
            dismiss()
            notifier.show(done, icon: "paperplane.fill")
        }
    }

    private func leave() {
        guard !text.isBlank else { return dismiss() }
        confirmation = Confirmation(
            title: "Abandonner ce message ?", text: "Votre texte ne sera pas enregistré.", confirm: "Abandonner"
        ) { dismiss() }
    }
}

/// Nouveau mail Gmail, ou réponse dans sa conversation.
struct MailComposeView: View {
    @Environment(AppContainer.self) private var container
    @State private var to: String
    @State private var subject: String
    private let replyTo: String?

    init(to: String, subject: String, replyTo: String?) {
        _to = State(initialValue: to)
        _subject = State(initialValue: subject)
        self.replyTo = replyTo
    }

    var body: some View {
        ComposePage(
            title: replyTo == nil ? "Nouveau mail" : "Répondre", subject: $subject, maxLength: 20_000,
            hasRecipient: !to.isBlank, isReply: replyTo != nil, done: "Mail envoyé.", onSend: send
        ) {
            Section {
                HStack(alignment: .firstTextBaseline) {
                    Text("À").foregroundStyle(.secondary).accessibilityHidden(true)
                    PlainField("Destinataire", text: $to, contentType: .emailAddress, keyboard: .emailAddress)
                }
            }
        }
    }

    private func send(_ subject: String, _ text: String) async throws {
        var body: [String: JSON] = ["to": .string(to.trimmed), "subject": .string(subject), "body": .string(text)]
        if let replyTo { body["replyToMessageId"] = .string(replyTo) }
        try await container.api.post("/api/gmail/send", .object(body))
        MailEdits.shared.markSent()
    }
}

/// Nouveau message à une personne de l'école, ou réponse.
struct SchoolComposeView: View {
    fileprivate static let maxRecipients = 20

    @Environment(AppContainer.self) private var container
    @State private var loader = Loader<[Recipient]>()
    @State private var subject: String
    /// Clés des destinataires choisis.
    @State private var chosen: Set<String> = []
    @State private var hasStarted = false
    @State private var isPicking = false
    private let recipient: Recipient?
    private let isReply: Bool

    init(subject: String, recipient: Recipient?, isReply: Bool) {
        _subject = State(initialValue: subject)
        self.recipient = recipient
        self.isReply = isReply
    }

    private var people: [Recipient] { (loader.data ?? []).filter { chosen.contains($0.key) } }
    private var sender: Recipient? { loader.data?.first { $0.key == recipient?.key } }

    var body: some View {
        ComposePage(
            title: isReply ? "Répondre" : "Nouveau message", subject: $subject, maxLength: 10_000,
            hasRecipient: !people.isEmpty, isReply: isReply, done: "Message envoyé.", onSend: send
        ) {
            Section("Destinataires") { recipients }
        }
        .loads(loader) { try await container.school.recipients() }
        // L'expéditeur est choisi d'office, une seule fois : on peut le retirer.
        .onChange(of: sender, initial: true) { _, sender in
            guard let sender, !hasStarted else { return }
            chosen = [sender.key]
            hasStarted = true
        }
        .sheet(isPresented: $isPicking) { RecipientSheet(list: loader.data ?? [], chosen: $chosen) }
    }

    @ViewBuilder private var recipients: some View {
        if let list = loader.data {
            if list.isEmpty {
                Notice("Votre établissement ne vous permet d’écrire à personne depuis École Directe.")
            } else {
                if isReply, sender == nil {
                    Notice("L’expéditeur ne fait pas partie des personnes à qui vous pouvez écrire.", tone: .info)
                }
                ForEach(people, id: \.key) { row($0) }
                Button("Choisir", systemImage: "person.2") { isPicking = true }
            }
        } else if let error = loader.error {
            SchoolFailure(error: error) { await loader.reload() }
        } else {
            SkeletonRows(count: 1)
        }
    }

    private func row(_ person: Recipient) -> some View {
        HStack {
            RowText(person.name, text: person.detail)
            Button {
                withAnimation { _ = chosen.remove(person.key) }
            } label: {
                Image(systemName: "xmark.circle.fill").frame(minWidth: 44, minHeight: 44).contentShape(.rect)
            }
            .buttonStyle(.borderless)
            .foregroundStyle(.secondary)
            .accessibilityLabel("Retirer \(person.name)")
        }
    }

    private func send(_ subject: String, _ text: String) async throws {
        try await container.school.sendMessage(to: people, subject: subject, body: text)
    }
}

private struct RecipientSheet: View {
    @Environment(\.dismiss) private var dismiss
    let list: [Recipient]
    @Binding var chosen: Set<String>

    @State private var search = ""

    private var isFull: Bool { chosen.count >= SchoolComposeView.maxRecipients }

    var body: some View {
        let shown = filterRecipients(list, search)
        SheetPage(
            "Destinataires", subtitle: "\(chosen.count) sur \(SchoolComposeView.maxRecipients) au maximum",
            canClose: false
        ) {
            List {
                if shown.isEmpty { Text("Aucun destinataire trouvé.").foregroundStyle(.secondary) }
                ForEach(shown, id: \.key) { row($0) }
            }
            .searchable(text: $search, prompt: "Rechercher un destinataire")
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Valider", systemImage: "checkmark") { dismiss() }
                }
            }
        }
    }

    private func row(_ person: Recipient) -> some View {
        let isChosen = chosen.contains(person.key)
        return Button {
            chosen.formSymmetricDifference([person.key])
        } label: {
            HStack {
                RowText(person.name, text: person.detail)
                if isChosen { Image(systemName: "checkmark").fontWeight(.semibold).foregroundStyle(.tint) }
            }
        }
        .foregroundStyle(.primary)
        .disabled(!isChosen && isFull)
        .accessibilityAddTraits(isChosen ? .isSelected : [])
    }
}
