import SwiftUI

/* Mot de passe et double authentification : Paramètres, et étape obligatoire des administrateurs. */

struct PasswordFields: View {
    @Environment(AppContainer.self) private var container
    @Environment(Notifier.self) private var notifier
    let account: AccountInfo
    let onDone: () async -> Void

    @State private var current = ""
    @State private var username = ""
    @State private var next = ""
    @State private var action = FormAction()

    private var isReady: Bool {
        next.count >= 8 && (account.hasPassword ? !current.isEmpty : !username.isBlank)
    }

    var body: some View {
        Section {
            if account.hasPassword {
                PasswordField("Mot de passe actuel", text: $current)
            } else {
                PlainField("Nom d’utilisateur", text: $username, contentType: .username)
            }
            PasswordField(account.hasPassword ? "Nouveau mot de passe" : "Mot de passe", text: $next, isNew: true)
        } header: {
            Text(account.hasPassword ? "Changer le mot de passe" : "Créer un mot de passe")
        } footer: {
            Text("8 caractères minimum.")
        }
        .onSubmit(submit)
        Section {
            FormError(action.error)
            SubmitButton(
                account.hasPassword ? "Changer le mot de passe" : "Créer un mot de passe", isBusy: action.isBusy, action: submit
            )
            .disabled(!isReady)
        }
    }

    private func submit() {
        guard isReady else { return }
        action.run {
            var body: [String: JSON] = ["newPassword": .string(next)]
            if account.hasPassword {
                body["currentPassword"] = .string(current)
            } else {
                body["username"] = .string(username.trimmed)
            }
            try await container.api.post("/api/account/password", .object(body))
            current = ""
            next = ""
            notifier.show(account.hasPassword ? "Mot de passe modifié." : "Mot de passe créé.", icon: "checkmark.circle.fill")
            await onDone()
        }
    }
}

struct TotpFields: View {
    let account: AccountInfo
    let isAdmin: Bool
    let onDone: () async -> Void

    var body: some View {
        if !account.hasPassword {
            Section("Double authentification") {
                Hint("Créez d’abord un mot de passe pour activer la double authentification.")
            }
        } else if account.totpEnabled {
            TotpActive(account: account, isAdmin: isAdmin, onDone: onDone)
        } else {
            TotpSetupFields(isAdmin: isAdmin, onDone: onDone)
        }
    }
}

private struct TotpActive: View {
    @Environment(AppContainer.self) private var container
    let account: AccountInfo
    let isAdmin: Bool
    let onDone: () async -> Void

    @State private var password = ""
    @State private var code = ""
    @State private var isAsking = false
    @State private var action = FormAction()

    private var isReady: Bool { !password.isEmpty && code.count == 6 }

    private var requiresCode: Binding<Bool> {
        Binding { account.totpLoginRequired } set: { required in
            if required { requireCode() } else { isAsking = true }
        }
    }

    var body: some View {
        Section {
            Label("La double authentification (TOTP) est active.", systemImage: "checkmark.shield.fill")
            if isAdmin {
                Toggle("Demander le code à la connexion", isOn: requiresCode)
                    .disabled(action.isBusy)
                    .sheet(isPresented: $isAsking) {
                        CodeSheet(text: "Saisissez un code pour ne plus le demander à la connexion, quelle que soit la méthode.") {
                            try await stopAsking($0)
                        }
                    }
            }
        } header: {
            Text("Double authentification")
        } footer: {
            if isAdmin { Text("Le panel Admin demande toujours le code, même si cette option est désactivée.") }
        }
        Section {
            PasswordField("Mot de passe", text: $password)
            CodeField(code: $code)
        } footer: {
            if isAdmin {
                Text(
                    """
                    Nouveau téléphone ou nouvelle application ? Confirmez avec votre mot de passe et un code actuel : vous \
                    ajouterez la nouvelle application juste après.
                    """
                )
            }
        }
        .onSubmit(submit)
        Section {
            FormError(action.error)
            SubmitButton(
                isAdmin ? "Changer d’application" : "Désactiver", isBusy: action.isBusy, role: isAdmin ? nil : .destructive,
                action: submit
            )
            .disabled(!isReady)
        }
    }

    private func requireCode() {
        action.run {
            try await container.api.patch("/api/account/totp/login", ["required": true])
            await onDone()
        }
    }

    private func stopAsking(_ value: String) async throws {
        try await container.api.patch("/api/account/totp/login", ["required": false, "code": .string(value)])
        isAsking = false
        await onDone()
    }

    private func submit() {
        guard isReady else { return }
        action.run {
            try await container.api.post(
                "/api/account/totp/disable", ["password": .string(password), "code": .string(code)]
            )
            password = ""
            code = ""
            // Un administrateur doit aussitôt en ajouter une nouvelle : cette étape remplace l'application.
            if isAdmin { container.session.updateUser { $0.totpSetupRequired = true } } else { await onDone() }
        }
    }
}

private struct TotpSetupFields: View {
    @Environment(AppContainer.self) private var container
    @Environment(\.openURL) private var openURL
    let isAdmin: Bool
    let onDone: () async -> Void

    @State private var setup: TotpSetup?
    @State private var code = ""
    @State private var action = FormAction()

    private var intro: String {
        isAdmin
            ? "Obligatoire pour un compte administrateur : un code temporaire protège votre connexion et le panel Admin."
            : "Fortement recommandé : protégez votre connexion avec un code temporaire."
    }

    var body: some View {
        if let setup {
            Section {
                Text(grouped(setup.secret))
                    .font(.title3.monospaced())
                    .textSelection(.enabled)
                    .accessibilityLabel("Secret : \(setup.secret.map(String.init).joined(separator: " "))")
                Button("Ouvrir l’application d’authentification", systemImage: "arrow.up.forward.app") {
                    if let url = URL(string: setup.otpauthUri) { openURL(url) }
                }
            } header: {
                Text("Double authentification")
            } footer: {
                Text(
                    """
                    Ajoutez ce secret dans votre application d’authentification (Mots de passe, 1Password, Google \
                    Authenticator…), puis saisissez le code à 6 chiffres.
                    """
                )
            }
            Section { CodeField(code: $code) }.onSubmit(enable)
            Section {
                FormError(action.error)
                SubmitButton("Valider", isBusy: action.isBusy, action: enable).disabled(code.count != 6)
            }
            Section { Button("Annuler", role: .cancel) { self.setup = nil } }
        } else {
            Section("Double authentification") {
                Hint(intro)
                FormError(action.error)
            }
            Section {
                SubmitButton("Activer la double authentification", isBusy: action.isBusy) {
                    action.run { setup = try await container.api.post("/api/account/totp/setup") }
                }
            }
        }
    }

    /// Par quatre, plus facile à recopier.
    private func grouped(_ secret: String) -> String {
        let characters = Array(secret)
        return stride(from: 0, to: characters.count, by: 4)
            .map { String(characters[$0..<min($0 + 4, characters.count)]) }
            .joined(separator: " ")
    }

    private func enable() {
        guard code.count == 6 else { return }
        action.run {
            try await container.api.post("/api/account/totp/enable", ["code": .string(code)])
            setup = nil
            code = ""
            await onDone()
        }
    }
}
