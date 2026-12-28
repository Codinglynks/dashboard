import SwiftUI

private enum LoginMethod: String, CaseIterable {
    case school = "École Directe"
    case panel = "Compte Panel"
}

private struct MethodPicker: View {
    @Binding var method: LoginMethod

    var body: some View {
        Section {
            Picker("Méthode de connexion", selection: $method) {
                ForEach(LoginMethod.allCases, id: \.self) { Text($0.rawValue).tag($0) }
            }
            .pickerStyle(.segmented)
            .listRowInsets(EdgeInsets())
            .listRowBackground(Color.clear)
        }
    }
}

struct LoginView: View {
    @Environment(AppContainer.self) private var container
    @State private var config = Loader<AuthConfig>()
    @State private var school = SchoolSignIn(.login)
    @State private var panel = PanelSignIn()
    @State private var method = LoginMethod.school
    @State private var isPasting = false
    @State private var invitation: String?

    var body: some View {
        if let invitation {
            InvitationView(token: invitation, withSchool: config.data?.edServerEnabled == true) { self.invitation = nil }
        } else {
            login
        }
    }

    private var login: some View {
        AuthPage("Panel", text: "Notes, devoirs, agenda et mails au même endroit.") {
            if let data = config.data {
                if data.edServerEnabled { MethodPicker(method: $method) }
                if data.edServerEnabled, method == .school { SchoolFields(school) } else { PanelFields(signIn: panel) }
                Section {
                    Button("J’ai un lien d’invitation") { isPasting = true }
                } footer: {
                    PrivacyText(before: "En vous connectant, vous acceptez la ", after: ".")
                }
            } else if let error = config.error {
                ErrorView(error: error) { await config.reload() }
            } else {
                ProgressView().frame(maxWidth: .infinity).listRowBackground(Color.clear).accessibilityLabel("Chargement")
            }
        }
        .loads(config) { try await container.session.config() }
        .schoolSteps(school)
        .sheet(item: $panel.challenge) { challenge in
            CodeSheet { try await panel.confirm($0, challenge.id, container) }
        }
        .sheet(isPresented: $isPasting) {
            InvitationSheet { token in
                isPasting = false
                invitation = token
            }
        }
    }
}

// MARK: - Compte Panel

@MainActor
@Observable
private final class PanelSignIn {
    struct Challenge: Identifiable {
        let id: String
    }

    let action = FormAction()
    var username = ""
    var password = ""
    var challenge: Challenge?

    var isReady: Bool { !username.isBlank && !password.isEmpty }

    func submit(_ container: AppContainer) {
        guard isReady else { return }
        action.run {
            let body: JSON = ["username": .string(self.username.trimmed), "password": .string(self.password)]
            let result: LoginResult = try await container.api.post("/api/auth/login", body)
            if result.status == "totp_required" {
                self.challenge = Challenge(id: result.challengeId ?? "")
            } else {
                try await container.session.refresh()
            }
        }
    }

    func confirm(_ code: String, _ challenge: String, _ container: AppContainer) async throws {
        try await container.api.post("/api/auth/login/totp", ["challengeId": .string(challenge), "code": .string(code)])
        self.challenge = nil
        action.run { try await container.session.refresh() }
    }
}

private struct PanelFields: View {
    @Environment(AppContainer.self) private var container
    @Bindable var signIn: PanelSignIn

    var body: some View {
        Section {
            PlainField("Nom d’utilisateur", text: $signIn.username, contentType: .username)
            PasswordField("Mot de passe", text: $signIn.password)
        }
        .onSubmit { signIn.submit(container) }
        Section {
            FormError(signIn.action.error)
            SubmitButton("Se connecter", isBusy: signIn.action.isBusy) { signIn.submit(container) }.disabled(!signIn.isReady)
        }
    }
}

// MARK: - Invitation

/// Jeton d'un lien `…/invite/<jeton>`, ou le jeton seul.
func invitationToken(_ text: String) -> String? {
    var token = Substring(text.trimmed)
    if let range = token.range(of: "/invite/", options: .backwards) { token = token[range.upperBound...] }
    let clean = token.prefix { $0 != "?" && $0 != "#" }.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
    return clean.wholeMatch(of: /[A-Za-z0-9_-]{16,}/) == nil ? nil : clean
}

private struct InvitationSheet: View {
    let onToken: (String) -> Void
    @State private var link = ""

    private var token: String? { invitationToken(link) }

    var body: some View {
        SheetPage("Lien d’invitation") {
            Form {
                Section {
                    PlainField("Lien reçu", text: $link, contentType: .URL, keyboard: .URL)
                } footer: {
                    if !link.isBlank, token == nil {
                        Text("Ce lien n’est pas une invitation à Panel.").foregroundStyle(.red)
                    } else {
                        Text("Collez le lien reçu pour créer votre compte ou choisir un nouveau mot de passe.")
                    }
                }
                SubmitButton("Continuer") { token.map(onToken) }.disabled(token == nil)
            }
            .onSubmit { token.map(onToken) }
        }
        .presentationDetents([.medium])
    }
}

private struct InvitationView: View {
    @Environment(AppContainer.self) private var container
    let token: String
    let withSchool: Bool
    let onClose: () -> Void

    @State private var info = Loader<InvitationInfo>()

    var body: some View {
        Group {
            if let invitation = info.data {
                AcceptView(token: token, info: invitation, withSchool: withSchool, onClose: onClose)
            } else if let error = info.error {
                if error.isOffline {
                    AuthPage("Invitation") { ErrorView(error: error) { await info.reload() } }
                } else {
                    AuthPage("Lien invalide", text: "Les liens d’invitation sont à usage unique et expirent.") {
                        FormError("Ce lien est invalide, expiré ou déjà utilisé.")
                        SubmitButton("Retour à la connexion", action: onClose)
                    }
                }
            } else {
                LoadingView()
            }
        }
        .loads(info, key: token) { try await container.api.get("/api/auth/invitation/\(encode(token))") }
    }
}

private struct AcceptView: View {
    @Environment(AppContainer.self) private var container
    @Environment(Notifier.self) private var notifier
    let token: String
    let info: InvitationInfo
    let withSchool: Bool
    let onClose: () -> Void

    @State private var method: LoginMethod
    @State private var school: SchoolSignIn

    init(token: String, info: InvitationInfo, withSchool: Bool, onClose: @escaping () -> Void) {
        self.token = token
        self.info = info
        self.withSchool = withSchool
        self.onClose = onClose
        _method = State(initialValue: withSchool && info.kind != "reset" ? .school : .panel)
        _school = State(initialValue: SchoolSignIn(.register(invitation: token)))
    }

    private var isReset: Bool { info.kind == "reset" }

    private var text: String {
        if isReset { return "Choisissez un nouveau mot de passe (8 caractères minimum)." }
        if method == .school {
            return "Connectez-vous avec École Directe : votre compte est créé et rattaché en une étape."
        }
        return "Vous pourrez ensuite rattacher Google et École Directe dans les paramètres."
    }

    var body: some View {
        AuthPage(isReset ? "Nouveau mot de passe" : "Créer votre compte", text: text) {
            if withSchool, !isReset { MethodPicker(method: $method) }
            if method == .school {
                SchoolFields(school)
            } else {
                NewAccountFields(token: token, info: info) {
                    if isReset {
                        notifier.show("Mot de passe modifié. Vous pouvez vous connecter.", icon: "checkmark.circle.fill")
                        onClose()
                    } else {
                        try await container.session.refresh()
                    }
                }
            }
            Section { Button("Retour à la connexion", action: onClose) }
        }
        .schoolSteps(school)
    }
}

private struct NewAccountFields: View {
    private static let providers = ["password": "Mot de passe", "ecoledirecte": "École Directe", "google": "Google"]

    @Environment(AppContainer.self) private var container
    let token: String
    let info: InvitationInfo
    let onDone: () async throws -> Void

    @State private var name = ""
    @State private var username = ""
    @State private var password = ""
    @State private var hasAccepted = false
    @State private var removed: Set<String> = []
    @State private var action = FormAction()

    private var isReset: Bool { info.kind == "reset" }
    private var needsUsername: Bool { !isReset || info.needsUsername }

    private var isReady: Bool {
        guard password.count >= 8, !needsUsername || !username.isBlank else { return false }
        return isReset || (!name.isBlank && hasAccepted)
    }

    var body: some View {
        Section {
            if !isReset { TextField("Nom affiché", text: $name).textContentType(.name) }
            if needsUsername { PlainField("Nom d’utilisateur", text: $username, contentType: .username) }
            PasswordField("Mot de passe", text: $password, isNew: true)
            if !isReset { PrivacyToggle(isOn: $hasAccepted) }
        } footer: {
            Text("8 caractères minimum.")
        }
        .onSubmit(submit)
        if !info.identities.isEmpty {
            Section {
                ForEach(info.identities) { identity in
                    Toggle(label(identity), isOn: keeps(identity.id))
                }
            } footer: {
                Text("Autres méthodes de connexion à ce compte : décochez celles que vous ne reconnaissez pas.")
            }
        }
        Section {
            FormError(action.error)
            SubmitButton(isReset ? "Enregistrer" : "Créer mon compte", isBusy: action.isBusy, action: submit).disabled(!isReady)
        }
    }

    private func label(_ identity: Identity) -> String {
        [Self.providers[identity.provider] ?? identity.provider, identity.label].compactMap(\.self).joined(separator: " · ")
    }

    private func keeps(_ id: String) -> Binding<Bool> {
        Binding { !removed.contains(id) } set: { keeps in
            if keeps { removed.remove(id) } else { removed.insert(id) }
        }
    }

    private func submit() {
        guard isReady else { return }
        action.run {
            var body: [String: JSON] = ["token": .string(token), "password": .string(password)]
            if needsUsername { body["username"] = .string(username.trimmed) }
            if isReset {
                body["unlink"] = .array(removed.sorted().map(JSON.string))
            } else {
                body["displayName"] = .string(name.trimmed)
                body["acceptPrivacy"] = .bool(hasAccepted)
            }
            try await container.api.post(isReset ? "/api/auth/reset-password" : "/api/auth/register", .object(body))
            try await onDone()
        }
    }
}
