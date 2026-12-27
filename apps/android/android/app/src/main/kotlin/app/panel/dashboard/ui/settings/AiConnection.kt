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
    val keyUrl: String,
    val privacyUrl: String,
    val free: String,
    val paid: String,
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
    ;

    companion object {
        fun of(id: String?) = entries.find { it.id == id }
    }
}

private const val TERMS_CHECKED = "décembre 2026"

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
        "Facultatif. Reliez une IA avec votre propre clé API pour repérer les mails qui attendent une réponse et proposer un objectif à " +
            "chaque séance de révision. Sans IA, Panel se base sur les destinataires, les réponses déjà envoyées et les mots-clés.",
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
            "demandez des objectifs de révision.\n\n• Offre gratuite : ${provider.free}\n• Offre payante : ${provider.paid}\n" +
            "• Conservation : ${provider.retention}\n\nVérifié en $TERMS_CHECKED, ces conditions peuvent changer.",
    )
    SecondaryButton("Conditions du fournisseur", { context.openWeb(provider.privacyUrl) }, icon = R.drawable.ic_open_in_new)

    current?.let { statusError(it.status) }?.let { Notice(it) }
    if (saved != null && current == null) {
        Help("${AiProvider.of(saved.provider)?.label ?: saved.provider} est relié : enregistrer une clé le remplace.")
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
        SecondaryButton("Créer une clé", { context.openWeb(provider.keyUrl) }, icon = R.drawable.ic_open_in_new)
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
