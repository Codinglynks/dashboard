package app.panel.dashboard.ui.admin

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import app.panel.dashboard.R
import app.panel.dashboard.data.model.AndroidMinimum
import app.panel.dashboard.data.model.Ok
import app.panel.dashboard.ui.components.ConfirmDialog
import app.panel.dashboard.ui.components.LoaderContent
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.LocalNotify
import app.panel.dashboard.ui.components.Page
import app.panel.dashboard.ui.components.PageColumn
import app.panel.dashboard.ui.components.PanelField
import app.panel.dashboard.ui.components.SecondaryButton
import app.panel.dashboard.ui.components.SectionTitle
import app.panel.dashboard.ui.components.SubmitButton
import app.panel.dashboard.ui.components.openWeb
import app.panel.dashboard.ui.components.privacyUrl
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

private val VERSION = Regex("""\d{1,6}\.\d{1,6}\.\d{1,6}""")
private const val VERSION_LENGTH = 20

@Composable
fun MaintenancePage(onBack: (() -> Unit)?) = Page("Maintenance", onBack = onBack) { padding ->
    PageColumn(padding, spacing = 12.dp) {
        SectionTitle("Application Android")
        AndroidVersion()
        SectionTitle("Rechargement du site")
        Reload()
        SectionTitle("Politique de confidentialité")
        PrivacyReset()
    }
}

/** Version nécessaire : en dessous, l'application n'affiche plus que son écran de mise à jour. */
@Composable
private fun AndroidVersion() {
    val api = LocalContainer.current.api
    val notify = LocalNotify.current
    val loader = rememberAdminLoader("android-minimum") { api.get<AndroidMinimum>("/api/admin/android-minimum") }
    var draft by rememberSaveable { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var confirming by remember { mutableStateOf(false) }
    val current = loader.data?.version
    val next = (draft ?: current.orEmpty()).trim().ifEmpty { null }
    Fact("Une application plus ancienne que la version nécessaire n’affiche plus que sa mise à jour. Laissez vide pour accepter toutes les versions.")
    AdminGate {
        LoaderContent(loader) { data ->
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                PanelField(
                    "Version nécessaire",
                    draft ?: current.orEmpty(),
                    {
                        draft = it.take(VERSION_LENGTH)
                        error = null
                    },
                    hint = data.published?.let { "Dernière version publiée : $it" } ?: "Aucune version Android n’est publiée.",
                    error = error,
                    capitalization = KeyboardCapitalization.None,
                    ime = ImeAction.Done,
                )
                SubmitButton(
                    "Enregistrer",
                    {
                        if (next == null || VERSION.matches(next)) confirming = true else error = "Numéro de version attendu, par exemple 1.2.0"
                    },
                    Modifier.fillMaxWidth(),
                    enabled = next != current,
                )
            }
        }
    }
    if (confirming) {
        ConfirmDialog(
            if (next == null) "Accepter toutes les versions ?" else "Exiger la version $next ?",
            if (next == null) {
                "Toutes les versions de l’application Android seront de nouveau acceptées."
            } else {
                "Les applications Android plus anciennes que la $next seront bloquées sur l’écran de mise à jour."
            },
            "Enregistrer",
            {
                api.put<Ok>("/api/admin/android-minimum", buildJsonObject { put("version", next) })
                loader.data = loader.data?.copy(version = next)
                draft = null
                notify("Version nécessaire enregistrée.")
            },
            { confirming = false },
            destructive = false,
        )
    }
}

@Composable
private fun Reload() {
    val api = LocalContainer.current.api
    val notify = LocalNotify.current
    var asking by remember { mutableStateOf(false) }
    Fact("Le site se recharge déjà après chaque mise à jour. Cet ordre le recharge sur tous les appareils connectés, dans la minute. L’application Android n’est pas concernée.")
    SecondaryButton("Forcer le rechargement", { asking = true }, icon = R.drawable.ic_refresh)
    if (asking) {
        ConfirmDialog(
            "Forcer le rechargement ?",
            "La page de tous les utilisateurs connectés sera rechargée.",
            "Recharger",
            {
                api.post<Ok>("/api/admin/refresh")
                notify("Ordre envoyé.")
            },
            { asking = false },
            destructive = false,
        )
    }
}

@Composable
private fun PrivacyReset() {
    val container = LocalContainer.current
    val context = LocalContext.current
    var asking by remember { mutableStateOf(false) }
    Fact("Tous les comptes, y compris le vôtre, devront accepter de nouveau la politique de confidentialité, dès leur prochaine action.")
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        SecondaryButton("Réafficher à tous", { asking = true }, icon = R.drawable.ic_policy)
        TextButton({ context.openWeb(privacyUrl(container)) }, Modifier.heightIn(min = 48.dp)) { Text("Lire la politique") }
    }
    if (asking) {
        ConfirmDialog(
            "Réafficher la politique de confidentialité à tous les comptes ?",
            "Chacun devra l’accepter de nouveau.",
            "Réafficher",
            { container.api.post<Ok>("/api/admin/privacy/reset") },
            { asking = false },
            destructive = false,
        )
    }
}
