import SwiftUI

/// Catégories des paramètres ; mêmes identifiants que sur le site (`/settings/<id>`), pour les liens des alertes.
private enum SettingsPage: String, CaseIterable, Identifiable {
    case display = "affichage"
    case general
    case notifications
    case connections = "connexions"
    case time = "temps-libre"
    case security = "securite"
    case about = "a-propos"

    var id: String { rawValue }

    static func of(_ id: String) -> SettingsPage? { id == "compte" ? .security : SettingsPage(rawValue: id) }

    var title: String {
        switch self {
        case .display: "Affichage"
        case .general: "Général"
        case .notifications: "Notifications"
        case .connections: "Connexions"
        case .time: "Temps libre"
        case .security: "Compte et sécurité"
        case .about: "À propos"
        }
    }

    var text: String {
        switch self {
        case .display: "Thème"
        case .general: "Page d’accueil, notes, présentation"
        case .notifications: "Notes, devoirs, mails, rappel du soir"
        case .connections: "École, Google, assistant IA"
        case .time: "Horaires, pauses et trajets"
        case .security: "Profil, mot de passe, appareils"
        case .about: "Version, licences"
        }
    }

    var icon: String {
        switch self {
        case .display: "circle.lefthalf.filled"
        case .general: "gearshape.fill"
        case .notifications: "bell.badge.fill"
        case .connections: "link"
        case .time: "clock.fill"
        case .security: "lock.fill"
        case .about: "info.circle.fill"
        }
    }

    var color: Color {
        switch self {
        case .display: .indigo
        case .general: .gray
        case .notifications: .red
        case .connections: .blue
        case .time: .orange
        case .security: .green
        case .about: .gray
        }
    }
}

struct SettingsView: View {
    init() {}

    var body: some View {
        List {
            Section {
                ForEach(SettingsPage.allCases) { page in
                    NavigationLink(value: Route.settingsSection(page.id)) {
                        SettingLabel(page.title, text: page.text, icon: page.icon, color: page.color)
                    }
                }
            }
        }
        .navigationTitle("Paramètres")
        .readableWidth()
    }
}

struct SettingsSectionView: View {
    private let page: SettingsPage

    init(section: String) {
        page = SettingsPage.of(section) ?? .display
    }

    var body: some View {
        content
            .navigationTitle(page.title)
            .navigationBarTitleDisplayMode(.inline)
            .scrollDismissesKeyboard(.interactively)
            .readableWidth()
            .showsActivity()
    }

    @ViewBuilder private var content: some View {
        switch page {
        case .display: DisplaySettings()
        case .general: GeneralSettings()
        case .notifications: NotificationsSettings()
        case .connections: ConnectionsSettings()
        case .time: FreeTimeSettings()
        case .security: AccountSettings()
        case .about: AboutSettings()
        }
    }
}

/// Réglage ou page, avec son icône de couleur.
struct SettingLabel: View {
    let title: String
    var text: String?
    let icon: String
    var color = Color.accentColor

    init(_ title: String, text: String? = nil, icon: String, color: Color = .accentColor) {
        self.title = title
        self.text = text
        self.icon = icon
        self.color = color
    }

    var body: some View {
        Label {
            RowText(title, text: text, titleLines: 3, textLines: 10)
        } icon: {
            IconBadge(icon, color: color)
        }
    }
}
