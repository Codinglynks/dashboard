import SwiftUI

/// Fournisseurs et conditions de packages/shared/src/ai.ts (AI_PROVIDER_INFO).
private enum AiProvider: String, CaseIterable {
    case anthropic, openai, gemini, mistral

    static let checked = "décembre 2026"

    var label: String {
        switch self {
        case .anthropic: "Claude (Anthropic)"
        case .openai: "OpenAI (ChatGPT)"
        case .gemini: "Gemini (Google)"
        case .mistral: "Mistral"
        }
    }

    var keyURL: URL {
        switch self {
        case .anthropic: URL(string: "https://platform.claude.com/settings/keys")!
        case .openai: URL(string: "https://platform.openai.com/api-keys")!
        case .gemini: URL(string: "https://aistudio.google.com/apikey")!
        case .mistral: URL(string: "https://console.mistral.ai/api-keys")!
        }
    }

    var privacyURL: URL {
        switch self {
        case .anthropic: URL(string: "https://www.anthropic.com/legal/privacy")!
        case .openai: URL(string: "https://openai.com/policies/privacy-policy/")!
        case .gemini: URL(string: "https://ai.google.dev/gemini-api/terms")!
        case .mistral: URL(string: "https://legal.mistral.ai/terms/privacy-policy")!
        }
    }

    var free: String {
        switch self {
        case .anthropic:
            "pas d’entraînement sur vos données ; les conditions de l’API ne distinguent pas les crédits offerts de l’usage payant."
        case .openai:
            """
            les jetons gratuits quotidiens supposent d’accepter le partage : vos données peuvent alors servir à l’entraînement.
            """
        case .gemini:
            """
            vos données peuvent servir à améliorer les produits de Google et être relues par des personnes. Google \
            déconseille d’y envoyer des informations personnelles.
            """
        case .mistral:
            """
            avec l’offre Experiment, vos données peuvent servir à l’entraînement, sauf si vous le désactivez dans la console \
            Mistral (menu Privacy).
            """
        }
    }

    var paid: String {
        switch self {
        case .anthropic: "pas d’entraînement sur vos données."
        case .openai: "pas d’entraînement sur vos données, sauf si vous activez le partage dans votre compte OpenAI."
        case .gemini:
            "pas d’entraînement sur vos données (la facturation doit être active sur le projet Google Cloud de la clé)."
        case .mistral: "avec l’offre Scale, pas d’entraînement sur vos données par défaut."
        }
    }

    var retention: String {
        switch self {
        case .anthropic: "environ 30 jours."
        case .openai: "30 jours au plus, pour détecter les abus."
        case .gemini: "durée limitée, pour détecter les abus."
        case .mistral: "30 jours, pour détecter les abus."
        }
    }

    var terms: String {
        """
        L’expéditeur, l’objet et le début de vos mails sont transmis à \(label), ainsi que l’énoncé d’un contrôle quand vous \
        demandez des objectifs de révision.

        • Offre gratuite : \(free)
        • Offre payante : \(paid)
        • Conservation : \(retention)

        Vérifié en \(Self.checked), ces conditions peuvent changer.
        """
    }
}

private func statusError(_ status: String) -> String? {
    switch status {
    case "invalid_key": "Le fournisseur refuse cette clé : enregistrez-en une nouvelle."
    case "quota": "Quota ou crédit épuisé chez le fournisseur. L’analyse reprendra automatiquement dès que possible."
    case "error": "La dernière analyse a échoué. Elle sera relancée automatiquement."
    default: nil
    }
}

/// IA reliée avec la clé de l'utilisateur. La clé est chiffrée par l'API et n'est jamais renvoyée.
struct AiConnection: View {
    @Environment(AppContainer.self) private var container
    @Environment(\.linked) private var linked
    @Binding var confirmation: Confirmation?
    @State private var settings = Loader<AiSettingsResponse>()

    var body: some View {
        Section {
            Hint(
                """
                Facultatif. Reliez une IA avec votre propre clé API pour repérer les mails qui attendent une réponse et \
                proposer un objectif à chaque séance de révision. Sans IA, Panel se base sur les destinataires, les réponses \
                déjà envoyées et les mots-clés.
                """
            )
            if !linked.google.features.gmail {
                Hint("Pour l’analyse de vos mails, connectez d’abord Gmail (lecture).")
            }
            LoaderContent(settings) { AiFields(saved: $0.settings, loader: settings, confirmation: $confirmation) }
        } header: {
            Text("Assistant IA")
        }
        .loads(settings) { try await container.api.get("/api/ai") }
    }
}

private struct AiFields: View {
    @Environment(AppContainer.self) private var container
    @Environment(Notifier.self) private var notifier
    let saved: AiSettings?
    let loader: Loader<AiSettingsResponse>
    @Binding var confirmation: Confirmation?

    @State private var choice: AiProvider?
    @State private var isReplacing = false
    @State private var key = ""
    @State private var action = FormAction()

    private var provider: AiProvider { choice ?? saved.flatMap { AiProvider(rawValue: $0.provider) } ?? .anthropic }
    private var current: AiSettings? { saved?.provider == provider.rawValue ? saved : nil }
    private var needsKey: Bool { current == nil || isReplacing || current?.status == "invalid_key" }

    private var selection: Binding<AiProvider> {
        Binding { provider } set: {
            choice = $0
            isReplacing = false
        }
    }

    var body: some View {
        Picker("IA", selection: selection) {
            ForEach(AiProvider.allCases, id: \.self) { Text($0.label).tag($0) }
        }
        Hint(provider.terms)
        Link("Conditions du fournisseur", destination: provider.privacyURL)
        if let problem = current.flatMap({ statusError($0.status) }) { Notice(problem) }
        if let saved, current == nil {
            Hint("\(AiProvider(rawValue: saved.provider)?.label ?? saved.provider) est relié : enregistrer une clé le remplace.")
        }
        if let current, current.status != "invalid_key" { AiModelPicker(settings: current, loader: loader) }
        if needsKey { keyFields } else { Button("Remplacer la clé") { isReplacing = true } }
        if current != nil { Button("Supprimer la clé et les analyses", role: .destructive, action: askRemoval) }
    }

    @ViewBuilder private var keyFields: some View {
        SecureField("Clé API", text: $key).autocorrectionDisabled().textInputAutocapitalization(.never).onSubmit(save)
        FormError(action.error)
        Button(action: save) {
            HStack {
                Text("Enregistrer la clé").fontWeight(.semibold)
                if action.isBusy { ProgressView() }
            }
        }
        .disabled(key.isBlank || action.isBusy)
        Link("Créer une clé", destination: provider.keyURL)
        Hint("L’usage est facturé sur votre compte chez le fournisseur.")
    }

    private func save() {
        guard !key.isBlank else { return }
        action.run {
            let body: JSON = ["provider": .string(provider.rawValue), "apiKey": .string(key.trimmed)]
            loader.data = try await container.api.put("/api/ai", body)
            key = ""
            choice = nil
            isReplacing = false
            notifier.show("Clé enregistrée. Vos mails seront analysés à l’ouverture de Gmail.", icon: "checkmark.circle.fill")
        }
    }

    private func askRemoval() {
        confirmation = Confirmation(
            title: "Supprimer la clé API ?", text: "Les analyses de vos mails seront supprimées aussi.", confirm: "Supprimer"
        ) {
            try await container.api.delete("/api/ai")
            loader.data = AiSettingsResponse()
            isReplacing = false
        }
    }
}

private struct AiModelPicker: View {
    @Environment(AppContainer.self) private var container
    @Environment(Notifier.self) private var notifier
    let settings: AiSettings
    let loader: Loader<AiSettingsResponse>

    @State private var models = Loader<AiModels>()

    private var options: [AiModel] {
        let known = models.data?.models ?? []
        let isKnown = known.contains { $0.id == settings.model }
        return isKnown ? known : [AiModel(id: settings.model, name: settings.model)] + known
    }

    private var selection: Binding<String> {
        Binding { settings.model } set: { model in
            notifier.run { loader.data = try await container.api.patch("/api/ai", ["model": .string(model)]) }
        }
    }

    var body: some View {
        Picker("Modèle", selection: selection) {
            ForEach(options) { Text($0.name).tag($0.id) }
        }
        .loads(models, key: settings.provider) { try await container.api.get("/api/ai/models") }
        if models.error != nil { Notice("Liste des modèles indisponible.", tone: .info) }
    }
}
