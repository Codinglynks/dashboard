import SwiftUI

/// Page d'un message ou d'une conversation : objet, contenu et pièces jointes, à une largeur lisible.
struct ReaderPage<Content: View>: View {
    @ViewBuilder let content: () -> Content

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16, content: content)
                .padding(16)
                .frame(maxWidth: 760, alignment: .leading)
                .frame(maxWidth: .infinity)
        }
        .background(Color(.systemGroupedBackground))
    }
}

extension ToolbarItemPlacement {
    /// Actions d'un message ouvert : en bas sur iPhone, comme dans Mail ; en haut quand la largeur le permet.
    static func reader(_ width: UserInterfaceSizeClass?) -> ToolbarItemPlacement {
        width == .compact ? .bottomBar : .topBarTrailing
    }
}

extension View {
    /// Sur iPhone, les actions du message prennent la place de la barre d'onglets.
    func readerBars(_ width: UserInterfaceSizeClass?) -> some View {
        toolbarVisibility(width == .compact ? .hidden : .automatic, for: .tabBar)
    }
}

/// Objet, en tête de la page.
struct MailSubject: View {
    let text: String

    init(_ text: String?) {
        self.text = (text ?? "").ifBlank("(sans objet)")
    }

    var body: some View {
        Text(text)
            .font(.title2.bold())
            .textSelection(.enabled)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityAddTraits(.isHeader)
    }
}

/// Personne et date d'un message ouvert.
struct MailAuthor: View {
    let name: String
    let date: String
    /// Nom dont viennent les initiales.
    let person: String

    init(_ name: String, date: String, person: String? = nil) {
        self.name = name
        self.date = date
        self.person = person ?? name
    }

    var body: some View {
        HStack(spacing: 12) {
            Monogram(person)
            VStack(alignment: .leading, spacing: 2) {
                Text(name).font(.headline)
                Text(date).font(.subheadline).foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .multilineTextAlignment(.leading)
        .accessibilityElement(children: .combine)
    }
}

struct Monogram: View {
    @ScaledMetric(relativeTo: .body) private var size: CGFloat = 40
    let name: String

    init(_ name: String) {
        self.name = name
    }

    var body: some View {
        let letters = initials(name)
        ZStack {
            if letters.isEmpty { Image(systemName: "person.fill") } else { Text(letters) }
        }
        .font(.system(size: size * 0.4, weight: .semibold, design: .rounded))
        .frame(width: size, height: size)
        .background(subjectColor(name).opacity(0.25), in: .circle)
        .accessibilityHidden(true)
    }
}

/// Pièces jointes d'un message ouvert.
struct MailFiles<Row: View>: View {
    let count: Int
    @ViewBuilder let row: (Int) -> Row

    var body: some View {
        if count > 0 {
            VStack(alignment: .leading, spacing: 8) {
                Text("Pièces jointes").font(.headline).accessibilityAddTraits(.isHeader)
                VStack(spacing: 0) {
                    ForEach(0..<count, id: \.self) { index in
                        if index > 0 { Divider().padding(.leading, 16) }
                        row(index)
                    }
                }
                .buttonStyle(CardRowStyle())
                .mailCard()
            }
        }
    }
}

/// Ligne d'une carte, qui s'ouvre sur toute sa surface comme dans une liste.
private struct CardRowStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            .background(configuration.isPressed ? Color(.tertiarySystemFill) : Color.clear)
            .contentShape(.rect)
    }
}

extension View {
    /// Carte d'une page de lecture, comme une section de liste.
    func mailCard() -> some View {
        background(Color(.secondarySystemGroupedBackground)).clipShape(.rect(cornerRadius: 26))
    }
}

/// Message à venir, de la forme de celui qui arrive.
struct MailPlaceholder: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            MailSubject(String(repeating: "m", count: 22))
            VStack(alignment: .leading, spacing: 16) {
                MailAuthor("Prénom Nom", date: "lun. 4 janv., 08:30")
                Text(String(repeating: "mmmmmm mmm ", count: 20))
            }
            .padding(16)
            .mailCard()
        }
        .redacted(reason: .placeholder)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Chargement")
    }
}

/// Choix du dossier où ranger un message ouvert.
struct MoveSheet: View {
    @Environment(\.dismiss) private var dismiss
    @State private var folders = Loader<[MailFolder]>()
    /// Dossier actuel : il ne peut pas être choisi.
    let current: String
    let load: () async throws -> [MailFolder]
    let onMove: (MailFolder) -> Void

    var body: some View {
        SheetPage("Changer de dossier") {
            List {
                LoaderContent(folders) { list in
                    ForEach(list) { folder in
                        Button {
                            dismiss()
                            onMove(folder)
                        } label: {
                            Label(folder.name, systemImage: folder.icon).foregroundStyle(.primary)
                        }
                        .disabled(folder.id == current)
                    }
                }
            }
            .loads(folders, load)
        }
        .presentationDetents([.medium, .large])
    }
}

/// Autorisation Google qui manque pour l'action demandée.
enum MailPermission: Sendable {
    case send, modify

    var title: String {
        switch self {
        case .send: "L’envoi de mails n’est pas activé"
        case .modify: "La modification des mails n’est pas activée"
        }
    }

    var text: String {
        switch self {
        case .send: "Autorisez « Gmail (envoi) » dans les paramètres pour envoyer des mails et y répondre."
        case .modify:
            """
            Autorisez « Gmail (modification) » dans les paramètres pour archiver, déplacer, supprimer et marquer vos \
            mails.
            """
        }
    }
}

extension GoogleStatus {
    func allows(_ permission: MailPermission) -> Bool {
        switch permission {
        case .send: features.send
        case .modify: features.modify
        }
    }
}

extension View {
    func explainsPermission(_ permission: Binding<MailPermission?>) -> some View {
        modifier(PermissionModifier(value: permission))
    }
}

private struct PermissionModifier: ViewModifier {
    @Environment(Navigator.self) private var navigator
    @Binding var value: MailPermission?

    func body(content: Content) -> some View {
        content.alert(
            value?.title ?? "",
            isPresented: Binding { value != nil } set: { if !$0 { value = nil } },
            presenting: value
        ) { _ in
            Button("Ouvrir les paramètres") { navigator.open(.settingsSection("connexions")) }
            Button("Fermer", role: .cancel) {}
        } message: { permission in
            Text(permission.text)
        }
    }
}
