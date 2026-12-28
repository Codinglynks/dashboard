import SwiftUI

/// Page demandée par une notification, jusqu'à ce qu'elle soit ouverte.
@MainActor
@Observable
final class PageRequest {
    static let shared = PageRequest()

    var url: String?
}

extension EnvironmentValues {
    /// Compte connecté et comptes reliés, disponibles dans toutes les pages.
    @Entry var user = SessionUser(id: "", displayName: "")
    @Entry var linked = Integrations()
}

/// Racine : connexion, étapes obligatoires, puis l'application.
struct RootView: View {
    let container: AppContainer
    @State private var notifier = Notifier()

    var body: some View {
        content
            .environment(container)
            .environment(notifier)
            .showsMessages()
            .environment(notifier)
            .opensLinks()
            .preferredColorScheme(scheme)
            .task {
                container.api.onPasswordRequired = { await askPassword(container) }
                if container.session.state == .loading { try? await container.session.refresh() }
            }
            // Déconnexion ou autre compte : rien de l'ancien ne reste en mémoire.
            .onChange(of: container.session.user?.id) { _, user in
                if user == nil {
                    container.integrations.reset()
                    container.planner.reset()
                }
            }
    }

    private var scheme: ColorScheme? {
        switch container.preferences.theme {
        case .auto: nil
        case .light: .light
        case .dark: .dark
        }
    }

    @ViewBuilder private var content: some View {
        switch container.session.state {
        case .loading:
            LoadingView()
        case .unreachable(let message):
            MessageView(icon: "wifi.slash", title: "Panel est injoignable", text: message, action: "Réessayer") {
                Task { try? await container.session.refresh() }
            }
        case .signedOut:
            LoginView()
        case .signedIn(let user):
            Group {
                if !user.privacyAccepted {
                    PrivacyGate()
                } else if user.totpSetupRequired {
                    TotpGate()
                } else {
                    SignedInView()
                }
            }
            .id(user.id)
            .environment(\.user, user)
        }
    }
}
