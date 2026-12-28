import SwiftUI

/* Étapes imposées par l'API avant d'ouvrir l'application. */

struct PrivacyGate: View {
    @Environment(AppContainer.self) private var container
    @State private var config = Loader<AuthConfig>()
    @State private var hasAccepted = false
    @State private var action = FormAction()

    private let text = """
    La politique de confidentialité de Panel a été mise à jour. Elle explique quelles données sont traitées et comment \
    les contrôler. Vous devez l’accepter pour accéder à votre compte.
    """

    var body: some View {
        AuthPage("Politique de confidentialité", text: text) {
            Section { PrivacyToggle(isOn: $hasAccepted) }
            Section {
                FormError(action.error)
                SubmitButton("Continuer", isBusy: action.isBusy, action: accept).disabled(!hasAccepted)
            }
            Section {
                LogoutButton()
            } footer: {
                if let email = config.data?.contactEmail {
                    Text(verbatim: "Une question ? Contactez l’administrateur : \(email)")
                }
            }
        }
        .loads(config) { try await container.session.config() }
    }

    private func accept() {
        action.run {
            try await container.api.post("/api/account/privacy/accept")
            container.session.updateUser { $0.privacyAccepted = true }
        }
    }
}

/// Administrateur sans double authentification ; sans mot de passe Panel, il en crée d'abord un.
struct TotpGate: View {
    @Environment(AppContainer.self) private var container
    @State private var account = Loader<AccountInfo>()

    var body: some View {
        AuthPage(
            "Double authentification", text: "Un compte administrateur doit être protégé par un code temporaire (TOTP)."
        ) {
            LoaderContent(account) { info in
                if info.hasPassword {
                    TotpFields(account: info, isAdmin: true) { try? await container.session.refresh() }
                } else {
                    Section {
                        Text(
                            """
                            Créez d’abord un mot de passe Panel : la double authentification y est rattachée. Vos autres \
                            méthodes de connexion ne changent pas.
                            """
                        )
                    }
                    PasswordFields(account: info) { await account.reload() }
                }
            }
            Section { LogoutButton() }
        }
        .loads(account) { try await container.api.get("/api/account") }
    }
}
