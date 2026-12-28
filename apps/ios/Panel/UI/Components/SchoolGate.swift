import SwiftUI

/// Rien de rattaché : ce que l'instance permet de rattacher. `what` : « vos notes », « vos documents »…
struct SchoolLinkPrompt: View {
    @Environment(Navigator.self) private var navigator
    @Environment(\.linked) private var linked
    let what: String

    init(_ what: String) {
        self.what = what
    }

    /// Écoles que l'instance permet de rattacher.
    private var schools: [School] {
        School.allCases.filter { $0 == .pronote ? linked.config.pronoteEnabled : linked.config.edServerEnabled }
    }

    var body: some View {
        let schools = self.schools
        if schools.count > 1 {
            prompt(
                "Aucun compte scolaire n’est rattaché",
                "Rattachez votre compte École Directe ou Pronote dans les paramètres pour afficher \(what).",
                "Rattacher un compte"
            )
        } else if let school = schools.first {
            prompt(
                "\(school.label) n’est pas rattaché",
                "Rattachez votre compte \(school.label) dans les paramètres pour afficher \(what).",
                "Rattacher \(school.label)"
            )
        } else {
            prompt(
                "École Directe n’est pas rattaché",
                "Le relais École Directe n’est pas configuré sur cette instance : cette page n’est pas disponible.",
                "Voir les paramètres"
            )
        }
    }

    private func prompt(_ title: String, _ text: String, _ action: String) -> some View {
        MessageView(icon: "graduationcap", title: title, text: text, action: action) {
            navigator.open(.settingsSection("connexions"))
        }
    }
}

/// Session de l'école expirée : les données déjà lues restent affichées, la reconnexion est proposée. Rien sinon.
struct SchoolReconnect: View {
    @Environment(\.linked) private var linked
    @State private var isOpen = false

    var body: some View {
        if linked.school.linked, linked.school.needsReauth {
            Notice(
                "Votre session \(linked.source.label) a expiré : reconnectez-vous pour mettre à jour vos données.",
                action: "Se reconnecter"
            ) { isOpen = true }
                .sheet(isPresented: $isOpen) { SchoolReconnectSheet(linked) }
        }
    }
}

/// Erreur d'une page de l'école : session expirée ou panne.
struct SchoolFailure: View {
    let error: ApiError
    let onRetry: () async -> Void

    var body: some View {
        if error.isSchoolReauth { SchoolReconnect() } else { ErrorView(error: error, onRetry: onRetry) }
    }
}

struct SchoolReconnectSheet: View {
    @Environment(\.dismiss) private var dismiss
    @State private var signIn: SchoolSignIn
    private let linked: Integrations

    init(_ linked: Integrations) {
        self.linked = linked
        _signIn = State(initialValue: SchoolSignIn(.link, passwordSaved: linked.ecoleDirecte.passwordSaved))
    }

    var body: some View {
        SheetPage("Se reconnecter", subtitle: "Votre session \(linked.source.label) a expiré.") {
            Form {
                if linked.source == .pronote {
                    PronoteFields(known: linked.pronote) { dismiss() }
                } else if linked.config.edServerEnabled {
                    SchoolFields(signIn)
                } else {
                    Notice("Le relais École Directe n’est pas configuré sur cette instance.")
                }
            }
            .schoolSteps(signIn)
        }
        .onChange(of: signIn.isDone) { dismiss() }
    }
}
