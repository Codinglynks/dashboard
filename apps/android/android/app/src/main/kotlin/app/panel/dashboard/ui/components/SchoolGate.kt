package app.panel.dashboard.ui.components

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import app.panel.dashboard.R
import app.panel.dashboard.data.api.ApiException
import app.panel.dashboard.data.model.AuthConfig
import app.panel.dashboard.data.model.School
import app.panel.dashboard.ui.auth.EcoleDirecteForm
import app.panel.dashboard.ui.auth.PronoteForm
import app.panel.dashboard.ui.auth.SchoolFormMode
import app.panel.dashboard.ui.navigation.LocalNavigator
import app.panel.dashboard.ui.navigation.SettingsSectionRoute

/** Rien de rattaché : ce que l'instance permet de rattacher. */
@Composable
fun SchoolNotLinked(what: String, modifier: Modifier = Modifier) {
    val navigator = LocalNavigator.current
    val config = LocalIntegrations.current.config
    val (title, text, action) = schoolNotice(config, what)
    MessageBox(R.drawable.ic_school, title, modifier, text, action, { navigator.open(SettingsSectionRoute("connexions")) })
}

private fun schoolNotice(config: AuthConfig, what: String): Triple<String, String, String> {
    val names = listOfNotNull("École Directe".takeIf { config.edServerEnabled }, "Pronote".takeIf { config.pronoteEnabled })
    return when (names.size) {
        0 -> Triple(
            "École Directe n’est pas rattaché",
            "Le relais École Directe n’est pas configuré sur cette instance : cette page n’est pas disponible.",
            "Voir les paramètres",
        )
        1 -> Triple(
            "${names[0]} n’est pas rattaché",
            "Rattachez votre compte ${names[0]} dans les paramètres pour afficher $what.",
            "Rattacher ${names[0]}",
        )
        else -> Triple(
            "Aucun compte scolaire n’est rattaché",
            "Rattachez votre compte École Directe ou Pronote dans les paramètres pour afficher $what.",
            "Rattacher un compte",
        )
    }
}

/** Session de l'école expirée : les données déjà lues restent affichées, la reconnexion est proposée. */
@Composable
fun SchoolReauthNotice(modifier: Modifier = Modifier) {
    val linked = LocalIntegrations.current
    var open by remember { mutableStateOf(false) }
    if (!linked.school.linked || !linked.school.needsReauth) return
    Notice(
        "Votre session ${linked.source.label} a expiré : reconnectez-vous pour mettre à jour vos données.",
        modifier,
        action = "Se reconnecter",
        onAction = { open = true },
    )
    if (open) SchoolReauthSheet { open = false }
}

@Composable
fun SchoolReauthSheet(onClose: () -> Unit) {
    val container = LocalContainer.current
    val linked = LocalIntegrations.current
    val user = LocalUser.current
    val done: suspend () -> Unit = {
        container.integrations.reloadSchools(user.id)
        onClose()
    }
    PanelSheet(onClose, "Se reconnecter", "Votre session ${linked.source.label} a expiré.") {
        when {
            linked.source == School.PRONOTE -> PronoteForm(done, known = linked.pronote)
            linked.config.edServerEnabled ->
                EcoleDirecteForm(SchoolFormMode.LINK, done, passwordSaved = linked.ecoleDirecte.passwordSaved)
            else -> Notice("Le relais École Directe n’est pas configuré sur cette instance.")
        }
    }
}

/** Erreur d'une page de l'école : session expirée ou panne. */
@Composable
fun SchoolErrorBox(error: ApiException, onRetry: () -> Unit, modifier: Modifier = Modifier) {
    if (error.isSchoolReauth) SchoolReauthNotice(modifier) else ErrorBox(error, onRetry, modifier)
}
