import SwiftUI

private let sectionErrors = [
    "google_disabled": "Google n’est pas configuré sur cette instance.",
    "google_not_connected": "Connectez Google Calendar dans les paramètres pour afficher votre agenda.",
    "google_reauth_required": "La connexion Google a expiré : reconnectez-la dans les paramètres.",
    "google_error": "Google est momentanément indisponible.",
]

func sectionError(_ code: String?) -> String {
    code.flatMap { sectionErrors[$0] } ?? "Indisponible pour le moment."
}

/// Date limite et temps estimé d'une réponse ; `isSoon` : elle presse.
func replyDetails(_ reply: MailReply, _ zone: TimeZone) -> (text: String, isSoon: Bool) {
    let day = reply.dueDate.flatMap { dateOf($0) }
    let due = day.map { relativeDue($0, zone) }
    let duration = reply.minutes.map { fmtDuration($0) }
    return ([due?.label, duration].compactMap(\.self).joined(separator: " • "), due?.soon == true)
}

/// Partie de l'accueil ; « Voir » ouvre la page qui la détaille.
struct HomeSection<Content: View>: View {
    private let title: String
    private let onOpen: (() -> Void)?
    private let content: Content

    init(_ title: String, onOpen: (() -> Void)? = nil, @ViewBuilder content: () -> Content) {
        self.title = title
        self.onOpen = onOpen
        self.content = content()
    }

    var body: some View {
        Section {
            content
        } header: {
            SectionHeader(title, action: onOpen == nil ? nil : "Voir") { onOpen?() }
        }
    }
}

/// Ligne de l'accueil : icône, texte et, à droite, une durée ou un délai.
struct HomeRow: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    let icon: String
    let color: Color
    let title: String
    var text: String?
    var textColor: Color?
    var detail: String?

    var body: some View {
        // En très grande taille de texte, le détail passe sous le texte.
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
            : AnyLayout(HStackLayout(spacing: 12))
        HStack(spacing: 12) {
            IconBadge(icon, color: color)
            layout {
                RowText(title, text: text, textColor: textColor)
                if let detail { Text(detail).font(.subheadline.weight(.medium)).foregroundStyle(.secondary) }
            }
        }
        .accessibilityElement(children: .combine)
    }
}
