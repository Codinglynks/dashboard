import SwiftUI

/// Connexion, rattachement ou création de compte avec École Directe, QCM et code TOTP compris. Le mot de passe reste en
/// mémoire le temps de la saisie ; Panel ne l'enregistre que si la case est cochée, après l'avertissement.
@MainActor
@Observable
final class SchoolSignIn {
    enum Mode: Equatable {
        case login, link
        case register(invitation: String)

        var path: String {
            switch self {
            case .login: "/api/auth/ecoledirecte/login"
            case .link: "/api/ecoledirecte/link"
            case .register: "/api/auth/ecoledirecte/register"
            }
        }

        var submit: String {
            switch self {
            case .login: "Se connecter"
            case .link: "Rattacher École Directe"
            case .register: "Créer mon compte"
            }
        }

        var answerPath: String { self == .login ? "/api/auth/ecoledirecte/mfa" : "\(path)/mfa" }
    }

    enum Step: Identifiable {
        case question(LoginResult)
        case code(challenge: String)

        var id: String {
            switch self {
            case .question(let question): "question:\(question.challengeId ?? "")"
            case .code(let challenge): "code:\(challenge)"
            }
        }
    }

    let mode: Mode
    let action = FormAction()
    var username = ""
    var password = ""
    var hasAccepted = false
    var remembers: Bool
    var isWarning = false
    var step: Step?
    private(set) var isDone = false

    init(_ mode: Mode, passwordSaved: Bool = false) {
        self.mode = mode
        remembers = passwordSaved
    }

    var isRegistering: Bool {
        if case .register = mode { true } else { false }
    }

    var isReady: Bool { !username.isBlank && !password.isEmpty && (!isRegistering || hasAccepted) }

    func submit(_ container: AppContainer) {
        guard isReady else { return }
        action.run {
            var body: [String: JSON] = ["identifiant": .string(self.username.trimmed), "password": .string(self.password)]
            if self.mode == .link { body["rememberPassword"] = .bool(self.remembers) }
            if case .register(let invitation) = self.mode {
                body["token"] = .string(invitation)
                body["acceptPrivacy"] = .bool(self.hasAccepted)
            }
            try await self.finish(self.send(.object(body), container), container)
        }
    }

    private func send(_ body: JSON, _ container: AppContainer) async throws -> LoginResult {
        do {
            return try await container.api.post(mode.path, body)
        } catch let error as ApiError where error.code == "invalid_credentials" {
            let help = "Vérifiez votre identifiant et votre mot de passe. Vérifiez aussi si vous n’avez pas reçu un e-mail " +
                "d’École Directe : il bloque parfois la connexion."
            throw ApiError(status: error.status, code: error.code, message: "\(error.message). \(help)")
        }
    }

    private func finish(_ result: LoginResult, _ container: AppContainer) async throws {
        switch result.status {
        case "ecoledirecte_mfa": step = .question(result)
        case "totp_required": step = .code(challenge: result.challengeId ?? "")
        default: try await complete(container)
        }
    }

    private func complete(_ container: AppContainer) async throws {
        password = ""
        if mode == .link {
            try await container.integrations.reloadSchools(container.session.user?.id ?? "")
        } else {
            try await container.session.refresh()
        }
        isDone = true
    }

    func answer(_ choice: Int, to question: LoginResult, _ container: AppContainer) async {
        var body: [String: JSON] = [
            "challengeId": JSON(question.challengeId), "choice": .int(choice), "password": .string(password),
        ]
        if mode == .link { body["rememberPassword"] = .bool(remembers) }
        do {
            let result: LoginResult = try await container.api.post(mode.answerPath, .object(body))
            step = nil
            action.run { try await self.finish(result, container) }
        } catch {
            step = nil
            action.error = "\(error.userMessage). Recommencez la connexion pour obtenir une nouvelle question."
        }
    }

    func confirm(_ code: String, _ challenge: String, _ container: AppContainer) async throws {
        try await container.api.post("/api/auth/login/totp", ["challengeId": .string(challenge), "code": .string(code)])
        step = nil
        action.run { try await self.complete(container) }
    }
}

/// Champs d'une connexion à École Directe ; la page qui les contient porte `.schoolSteps`.
struct SchoolFields: View {
    @Environment(AppContainer.self) private var container
    @Bindable var signIn: SchoolSignIn

    init(_ signIn: SchoolSignIn) {
        self.signIn = signIn
    }

    private var note: String {
        let saved = signIn.mode == .link && signIn.remembers
        let storage = saved
            ? "Transmis à École Directe et enregistré, chiffré, sur le serveur de Panel."
            : "Transmis à École Directe, jamais enregistré."
        return storage + " École Directe peut vous envoyer un e-mail pour autoriser cette connexion : il faudra sûrement " +
            "l’accepter (« Autoriser la connexion »), puis vous reconnecter."
    }

    private var remembers: Binding<Bool> {
        Binding { signIn.remembers } set: { isOn in
            if isOn { signIn.isWarning = true } else { signIn.remembers = false }
        }
    }

    var body: some View {
        Section {
            PlainField("Identifiant École Directe", text: $signIn.username, contentType: .username)
            PasswordField("Mot de passe École Directe", text: $signIn.password)
            if signIn.mode == .link { Toggle("Enregistrer le mot de passe", isOn: remembers) }
            if signIn.isRegistering { PrivacyToggle(isOn: $signIn.hasAccepted) }
        } footer: {
            Text(note)
        }
        .onSubmit { signIn.submit(container) }
        Section {
            FormError(signIn.action.error)
            SubmitButton(signIn.mode.submit, isBusy: signIn.action.isBusy) { signIn.submit(container) }
                .disabled(!signIn.isReady)
        }
    }
}

extension View {
    /// Étapes d'une connexion à École Directe : avertissement, QCM et code.
    func schoolSteps(_ signIn: SchoolSignIn) -> some View { modifier(SchoolSteps(signIn: signIn)) }
}

private struct SchoolSteps: ViewModifier {
    @Environment(AppContainer.self) private var container
    @Bindable var signIn: SchoolSignIn

    private let warning = """
    Votre mot de passe École Directe sera conservé, chiffré, sur le serveur de Panel, pour vous reconnecter \
    automatiquement quand la session expire.

    • Toute personne ayant accès au serveur et à sa clé de chiffrement (l’administrateur de cette instance, ou un \
    attaquant en cas de fuite) pourrait le lire et se connecter à votre compte École Directe.
    • Si vous utilisez ce mot de passe ailleurs, ces comptes seraient aussi exposés.
    • Panel se connectera à École Directe en votre nom, sans vous le redemander.

    Vous pouvez l’oublier à tout moment dans Paramètres, École Directe. Il est aussi effacé si École Directe le refuse.
    """

    func body(content: Content) -> some View {
        content
            .alert("Enregistrer le mot de passe", isPresented: $signIn.isWarning) {
                Button("Enregistrer") { signIn.remembers = true }
                Button("Annuler", role: .cancel) {}
            } message: {
                Text(warning)
            }
            .sheet(item: $signIn.step) { step in
                switch step {
                case .question(let question):
                    SchoolQuestionSheet(challenge: question) { await signIn.answer($0, to: question, container) }
                case .code(let challenge):
                    CodeSheet { try await signIn.confirm($0, challenge, container) }
                }
            }
    }
}

/// Rattachement ou reconnexion de Pronote. Le mot de passe sert une fois : Pronote rend un jeton propre à Panel.
struct PronoteFields: View {
    @Environment(AppContainer.self) private var container
    @State private var url: String
    @State private var kind: String
    @State private var username: String
    @State private var password = ""
    @State private var action = FormAction()
    private let onDone: () -> Void

    init(known: SchoolStatus? = nil, onDone: @escaping () -> Void = {}) {
        _url = State(initialValue: known?.url ?? "")
        _kind = State(initialValue: known?.kind ?? "student")
        _username = State(initialValue: known?.username ?? "")
        self.onDone = onDone
    }

    private var isReady: Bool { !url.isBlank && !username.isBlank && !password.isEmpty }

    var body: some View {
        Section {
            Picker("Type de compte", selection: $kind) {
                Text("Élève").tag("student")
                Text("Parent").tag("parent")
            }
            .pickerStyle(.segmented)
            PlainField("Adresse de l’espace Pronote", text: $url, contentType: .URL, keyboard: .URL)
            PlainField("Identifiant Pronote", text: $username, contentType: .username)
            PasswordField("Mot de passe Pronote", text: $password)
        } footer: {
            Text(
                """
                Transmis à Pronote uniquement, jamais enregistré. L’adresse est celle de la page de connexion de votre \
                espace (identifiants Pronote, pas ceux de l’ENT).
                """
            )
        }
        .onSubmit(submit)
        Section {
            FormError(action.error)
            SubmitButton("Rattacher Pronote", isBusy: action.isBusy, action: submit).disabled(!isReady)
        }
    }

    private func submit() {
        guard isReady else { return }
        action.run {
            try await container.api.post("/api/pronote/link", [
                "url": .string(url.trimmed),
                "kind": .string(kind),
                "identifiant": .string(username.trimmed),
                "password": .string(password),
            ])
            password = ""
            try await container.integrations.reloadSchools(container.session.user?.id ?? "")
            onDone()
        }
    }
}
