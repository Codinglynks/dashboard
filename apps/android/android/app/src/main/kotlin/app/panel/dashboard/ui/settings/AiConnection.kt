package app.panel.dashboard.ui.settings

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import app.panel.dashboard.R
import app.panel.dashboard.data.model.AiModel
import app.panel.dashboard.data.model.AiModels
import app.panel.dashboard.data.model.AiSettings
import app.panel.dashboard.data.model.AiSettingsResponse
import app.panel.dashboard.data.model.Ok
import app.panel.dashboard.domain.KEYLESS_PROVIDER
import app.panel.dashboard.ui.components.ConfirmDialog
import app.panel.dashboard.ui.components.DropdownField
import app.panel.dashboard.ui.components.FormError
import app.panel.dashboard.ui.components.Loader
import app.panel.dashboard.ui.components.LoaderContent
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.LocalIntegrations
import app.panel.dashboard.ui.components.LocalNotify
import app.panel.dashboard.ui.components.Notice
import app.panel.dashboard.ui.components.PasswordField
import app.panel.dashboard.ui.components.SecondaryButton
import app.panel.dashboard.ui.components.SectionTitle
import app.panel.dashboard.ui.components.SubmitButton
import app.panel.dashboard.ui.components.Tone
import app.panel.dashboard.ui.components.openWeb
import app.panel.dashboard.ui.components.rememberAction
import app.panel.dashboard.ui.components.rememberLoader
import app.panel.dashboard.ui.components.rememberQuickAction
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** Fournisseurs et conditions de packages/shared/src/ai.ts (AI_PROVIDER_INFO). */
private enum class AiProvider(
    val id: String,
    val label: String,
    /** `null` : sans clé. */
    val keyUrl: String?,
    val privacyUrl: String,
    val free: String,
    val paid: String?,
    val retention: String,
) {
    ANTHROPIC(
        "anthropic", "Claude (Anthropic)", "https://platform.claude.com/settings/keys", "https://www.anthropic.com/legal/privacy",
        "pas d’entraînement sur vos données ; les conditions de l’API ne distinguent pas les crédits offerts de l’usage payant.",
        "pas d’entraînement sur vos données.",
        "environ 30 jours.",
    ),
    OPENAI(
        "openai", "OpenAI (ChatGPT)", "https://platform.openai.com/api-keys", "https://openai.com/policies/privacy-policy/",
        "les jetons gratuits quotidiens supposent d’accepter le partage : vos données peuvent alors servir à l’entraînement.",
        "pas d’entraînement sur vos données, sauf si vous activez le partage dans votre compte OpenAI.",
        "30 jours au plus, pour détecter les abus.",
    ),
    GEMINI(
        "gemini", "Gemini (Google)", "https://aistudio.google.com/apikey", "https://ai.google.dev/gemini-api/terms",
        "vos données peuvent servir à améliorer les produits de Google et être relues par des personnes. Google déconseille d’y " +
            "envoyer des informations personnelles.",
        "pas d’entraînement sur vos données (la facturation doit être active sur le projet Google Cloud de la clé).",
        "durée limitée, pour détecter les abus.",
    ),
    MISTRAL(
        "mistral", "Mistral", "https://console.mistral.ai/api-keys", "https://legal.mistral.ai/terms/privacy-policy",
        "avec l’offre Experiment, vos données peuvent servir à l’entraînement, sauf si vous le désactivez dans la console Mistral " +
            "(menu Privacy).",
        "avec l’offre Scale, pas d’entraînement sur vos données par défaut.",
        "30 jours, pour détecter les abus.",
    ),
    OVH(
        KEYLESS_PROVIDER, "OVHcloud (gratuit)", null,
        "https://contract.eu.ovhapis.com/1.0/pdf/Conditions_particulieres_OVH_Stack-fr.pdf",
        "pas d’entraînement sur vos données, ni par OVHcloud, ni par les éditeurs des modèles. Les modèles sont hébergés dans l’Union " +
            "européenne.",
        null,
        "ni vos mails ni les réponses ne sont conservés ; l’adresse IP et la date de chaque requête le sont au moins un an.",
    ),
    ;

    val keyless get() = keyUrl == null

    companion object {
        fun of(id: String?) = entries.find { it.id == id }
    }
}

private const val TERMS_CHECKED = "décembre 2026"

private const val KEYLESS_QUOTA =
    "La limite de l’IA gratuite est atteinte. L’analyse reprendra automatiquement dès que possible."

private fun statusError(status: String) = when (status) {
    "invalid_key" -> "Le fournisseur refuse cette clé : enregistrez-en une nouvelle."
    "quota" -> "Quota ou crédit épuisé chez le fournisseur. L’analyse reprendra automatiquement dès que possible."
    "error" -> "La dernière analyse a échoué. Elle sera relancée automatiquement."
    else -> null
}

/** IA reliée avec la clé de l'utilisateur. La clé est chiffrée par l'API et n'est jamais renvoyée. */
@Composable
fun AiConnection() {
    val container = LocalContainer.current
    val linked = LocalIntegrations.current
    val settings = rememberLoader("ai") { container.api.get<AiSettingsResponse>("/api/ai") }
    SectionTitle("Assistant IA")
    Help(
        "Facultatif. Reliez une IA, avec votre propre clé API ou gratuitement avec OVHcloud, pour repérer les mails qui attendent une " +
            "réponse et proposer un objectif à chaque séance de révision. Sans IA, Panel se base sur les " +
            "destinataires, les réponses déjà envoyées et les mots-clés.",
    )
    if (!linked.google.features.gmail) Help("Pour l’analyse de vos mails, connectez d’abord Gmail (lecture).")
    LoaderContent(settings) { AiForm(it.settings, settings) }
}

@Composable
private fun AiForm(saved: AiSettings?, loader: Loader<AiSettingsResponse>) {
    val container = LocalContainer.current
    val context = LocalContext.current
    val notify = LocalNotify.current
    val action = rememberAction()
    var choice by rememberSaveable { mutableStateOf<AiProvider?>(null) }
    var replacing by rememberSaveable { mutableStateOf(false) }
    var removing by remember { mutableStateOf(false) }
    var key by remember { mutableStateOf("") }
    val provider = choice ?: AiProvider.of(saved?.provider) ?: AiProvider.ANTHROPIC
    val current = saved?.takeIf { it.provider == provider.id }

    DropdownField("IA", AiProvider.entries.map { it to it.label }, provider, {
        choice = it
        replacing = false
    })
    Help(
        "L’expéditeur, l’objet et le début de vos mails sont transmis à ${provider.label}, ainsi que l’énoncé d’un contrôle quand vous " +
            "demandez des objectifs de révision." +
            (if (provider.keyless) " L’application les envoie directement, sans clé ni compte." else "") +
            "\n\n• Offre gratuite : ${provider.free}\n" + provider.paid?.let { "• Offre payante : $it\n" }.orEmpty() +
            "• Conservation : ${provider.retention}\n\nVérifié en $TERMS_CHECKED, ces conditions peuvent changer.",
    )
    SecondaryButton("Conditions du fournisseur", { context.openWeb(provider.privacyUrl) }, icon = R.drawable.ic_open_in_new)

    if (provider.keyless) {
        Help(
            "OVHcloud limite cet accès à deux requêtes par minute et à 1000 caractères par requête. Seul le début de chaque mail est lu, et " +
                "l’analyse avance mail par mail tant que Gmail est ouvert dans Panel.",
        )
    }
    current?.let { if (provider.keyless && it.status == "quota") KEYLESS_QUOTA else statusError(it.status) }?.let { Notice(it) }
    if (saved != null && current == null) {
        val replace = if (provider.keyless) "activer cette IA" else "enregistrer une clé"
        Help("${AiProvider.of(saved.provider)?.label ?: saved.provider} est relié : $replace le remplace.")
    }
    if (provider.keyless) {
        KeylessForm(current != null, loader) { choice = null }
        return
    }
    if (current != null && current.status != "invalid_key") AiModelField(current, loader)
    if (current == null || replacing || current.status == "invalid_key") {
        val submit = {
            if (key.isNotBlank()) {
                action.run {
                    loader.data = container.api.put<AiSettingsResponse>(
                        "/api/ai",
                        buildJsonObject {
                            put("provider", provider.id)
                            put("apiKey", key.trim())
                        },
                    )
                    key = ""
                    choice = null
                    replacing = false
                    notify("Clé enregistrée. Vos mails seront analysés à l’ouverture de Gmail.")
                }
            }
        }
        PasswordField("Clé API", key, { key = it }, isNew = true, onDone = submit)
        FormError(action.error)
        SubmitButton("Enregistrer la clé", submit, Modifier.fillMaxWidth(), action.busy, key.isNotBlank())
        SecondaryButton("Créer une clé", { provider.keyUrl?.let { context.openWeb(it) } }, icon = R.drawable.ic_open_in_new)
        Help("L’usage est facturé sur votre compte chez le fournisseur.")
    } else {
        SecondaryButton("Remplacer la clé", { replacing = true }, icon = R.drawable.ic_key)
    }
    if (current != null) SecondaryButton("Supprimer la clé et les analyses", { removing = true }, icon = R.drawable.ic_delete)
    if (removing) {
        ConfirmDialog(
            "Supprimer la clé API ?",
            "Les analyses de vos mails seront supprimées aussi.",
            "Supprimer",
            {
                container.api.delete<Ok>("/api/ai")
                loader.data = AiSettingsResponse()
                replacing = false
            },
            { removing = false },
        )
    }
}

/** IA sans clé : rien à saisir, l'analyse se fait dans l'application. */
@Composable
private fun KeylessForm(active: Boolean, loader: Loader<AiSettingsResponse>, onSaved: () -> Unit) {
    val container = LocalContainer.current
    val notify = LocalNotify.current
    val action = rememberAction()
    var removing by remember { mutableStateOf(false) }
    if (active) {
        SecondaryButton("Désactiver et supprimer les analyses", { removing = true }, icon = R.drawable.ic_delete)
    } else {
        FormError(action.error)
        SubmitButton(
            "Activer",
            {
                action.run {
                    loader.data = container.api.put<AiSettingsResponse>("/api/ai", buildJsonObject { put("provider", KEYLESS_PROVIDER) })
                    onSaved()
                    notify("IA activée. Vos mails seront analysés à l’ouverture de Gmail.")
                }
            },
            Modifier.fillMaxWidth(),
            action.busy,
        )
    }
    if (removing) {
        ConfirmDialog(
            "Désactiver l’IA ?",
            "Les analyses de vos mails seront supprimées aussi.",
            "Désactiver",
            {
                container.api.delete<Ok>("/api/ai")
                loader.data = AiSettingsResponse()
            },
            { removing = false },
        )
    }
}

@Composable
private fun AiModelField(settings: AiSettings, loader: Loader<AiSettingsResponse>) {
    val container = LocalContainer.current
    val run = rememberQuickAction()
    val models = rememberLoader("ai-models", settings.provider) { container.api.get<AiModels>("/api/ai/models") }
    val known = models.data?.models.orEmpty()
    val options = if (known.any { it.id == settings.model }) known else listOf(AiModel(settings.model, settings.model)) + known
    DropdownField("Modèle", options.map { it.id to it.name }, settings.model, { model ->
        run { loader.data = container.api.patch<AiSettingsResponse>("/api/ai", buildJsonObject { put("model", model) }) }
    })
    if (models.error != null) Notice("Liste des modèles indisponible.", tone = Tone.INFO)
}
