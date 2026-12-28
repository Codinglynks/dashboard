package app.panel.dashboard.ui.settings

import androidx.annotation.DrawableRes
import androidx.compose.foundation.layout.fillMaxWidth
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
import androidx.lifecycle.compose.LifecycleResumeEffect
import app.panel.dashboard.R
import app.panel.dashboard.data.model.Ok
import app.panel.dashboard.data.model.SchoolStatus
import app.panel.dashboard.data.repo.Integrations
import app.panel.dashboard.data.model.School
import app.panel.dashboard.data.repo.quietly
import app.panel.dashboard.domain.fmtDateTime
import app.panel.dashboard.ui.auth.EcoleDirecteForm
import app.panel.dashboard.ui.auth.PronoteForm
import app.panel.dashboard.ui.auth.SchoolFormMode
import app.panel.dashboard.ui.components.ConfirmDialog
import app.panel.dashboard.ui.components.ItemGroup
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.LocalIntegrations
import app.panel.dashboard.ui.components.LocalNotify
import app.panel.dashboard.ui.components.LocalUser
import app.panel.dashboard.ui.components.Notice
import app.panel.dashboard.ui.components.PanelIcon
import app.panel.dashboard.ui.components.PanelListItem
import app.panel.dashboard.ui.components.PanelSheet
import app.panel.dashboard.ui.components.Place
import app.panel.dashboard.ui.components.SecondaryButton
import app.panel.dashboard.ui.components.SectionTitle
import app.panel.dashboard.ui.components.ShapedIcon
import app.panel.dashboard.ui.components.SubmitButton
import app.panel.dashboard.ui.components.Tone
import app.panel.dashboard.ui.components.openSignedIn
import app.panel.dashboard.ui.components.plannerState
import app.panel.dashboard.ui.components.rememberAction
import app.panel.dashboard.ui.components.rememberQuickAction

@Composable
fun ConnectionsSection() {
    val linked = LocalIntegrations.current
    Help("Vos identifiants et jetons sont chiffrés avant d’être enregistrés.")
    SchoolConnection(School.ECOLE_DIRECTE, linked.ecoleDirecte, linked.config.edServerEnabled)
    if (linked.config.pronoteEnabled || linked.pronote.linked) SchoolConnection(School.PRONOTE, linked.pronote, linked.config.pronoteEnabled)
    if (linked.google.enabled) {
        SectionTitle("Google")
        GoogleConnection(linked)
        if (linked.google.gmailEnabled) AiConnection()
    }
}

/** Une ligne d'information ou d'action d'une connexion. */
class Line(
    val title: String,
    @DrawableRes val icon: Int,
    val text: String? = null,
    val action: String? = null,
    val onAction: () -> Unit = {},
)

/** Toucher la ligne vaut son bouton : une zone de toucher large pour une action visible. */
@Composable
fun Lines(lines: List<Line>) = ItemGroup(lines) { line, place ->
    PanelListItem(
        line.title,
        place = place,
        text = line.text,
        leading = { ShapedIcon(line.icon) },
        trailing = line.action?.let { label -> { TextButton(line.onAction) { Text(label) } } },
        onClick = line.onAction.takeIf { line.action != null },
    )
}

// --- École Directe et Pronote ---

@Composable
private fun SchoolConnection(school: School, status: SchoolStatus, available: Boolean) {
    val container = LocalContainer.current
    val linked = LocalIntegrations.current
    val user = LocalUser.current
    val notify = LocalNotify.current
    val run = rememberQuickAction()
    val sync = rememberAction()
    val zone = plannerState().zone
    var form by rememberSaveable { mutableStateOf(false) }
    var removing by remember { mutableStateOf(false) }

    SectionTitle(school.label)
    if (school == School.PRONOTE && linked.ecoleDirecte.linked) {
        Notice("École Directe est rattaché : c’est lui qui est affiché. Pour utiliser Pronote, retirez École Directe dans Compte et sécurité.", tone = Tone.INFO)
    }
    when {
        !status.linked && !available -> Help("Le rattachement n’est pas disponible sur cette instance.")
        !status.linked && linked.school.linked -> SecondaryButton("Rattacher ${school.label}", { form = true }, icon = R.drawable.ic_link)
        !status.linked -> SubmitButton("Rattacher ${school.label}", { form = true }, Modifier.fillMaxWidth())
        else -> {
            if (status.needsReauth) {
                Notice("La session ${school.label} a expiré.", action = "Se reconnecter", onAction = { form = true })
            }
            Lines(
                listOfNotNull(
                    Line("Compte", R.drawable.ic_account_circle, status.displayName ?: status.username ?: "Rattaché"),
                    status.url?.let { Line("Espace", R.drawable.ic_link, it) },
                    Line("Dernière synchronisation", R.drawable.ic_sync, status.lastSyncAt?.let { fmtDateTime(it, zone) } ?: "Jamais", "Actualiser") {
                        sync.run {
                            val result = container.school.sync()
                            container.integrations.reloadSchools(user.id)
                            notify("${result.grades} note${if (result.grades > 1) "s" else ""} synchronisée${if (result.grades > 1) "s" else ""}.")
                        }
                    }.takeIf { school == linked.source && !status.needsReauth },
                    Line("Mot de passe enregistré", R.drawable.ic_key, "Reconnexion automatique", "Oublier") {
                        run {
                            container.api.delete<Ok>("/api/ecoledirecte/password")
                            container.integrations.reloadSchools(user.id)
                            notify("Mot de passe oublié.")
                        }
                    }.takeIf { status.passwordSaved },
                    Line("Se reconnecter", R.drawable.ic_refresh, "Avec un nouveau mot de passe, par exemple", "Ouvrir") { form = true }
                        .takeIf { !status.needsReauth },
                    Line("Détacher ${school.label}", R.drawable.ic_link_off, null, "Détacher") { removing = true }
                        .takeIf { school == School.PRONOTE },
                ),
            )
            sync.error?.let { Notice(it, tone = Tone.ERROR) }
            if (status.students.size > 1) {
                SectionTitle("Élève affiché")
                ItemGroup(status.students) { student, place ->
                    val chosen = student.id == status.selectedStudentId
                    PanelListItem(
                        student.name,
                        place = place,
                        text = student.className,
                        selected = chosen,
                        leading = { ShapedIcon(if (chosen) R.drawable.ic_check else R.drawable.ic_person) },
                        onClick = { if (!chosen && school == linked.source) run { container.integrations.selectStudent(user.id, student.id) } },
                    )
                }
            }
        }
    }
    if (form) {
        PanelSheet({ form = false }, if (status.linked) "Se reconnecter à ${school.label}" else "Rattacher ${school.label}") {
            val done: suspend () -> Unit = {
                // Fermer d'abord annulerait le rechargement.
                container.integrations.reloadSchools(user.id)
                form = false
            }
            if (school == School.PRONOTE) {
                PronoteForm(done, known = status)
            } else {
                EcoleDirecteForm(SchoolFormMode.LINK, done, passwordSaved = status.passwordSaved)
            }
        }
    }
    if (removing) {
        ConfirmDialog(
            "Détacher ${school.label} ?",
            "Ses données enregistrées par Panel seront supprimées. Vous pourrez le rattacher plus tard.",
            "Détacher",
            {
                container.api.delete<Ok>("/api/${school.id}")
                container.integrations.reloadSchools(user.id)
            },
            { removing = false },
            icon = R.drawable.ic_link_off,
        )
    }
}

// --- Google ---

enum class GoogleFeature(val label: String, val help: String, @DrawableRes val icon: Int, val optional: Boolean = false) {
    CALENDAR("Google Agenda", "Affiche votre agenda, calcule vos créneaux libres et y place vos tâches.", R.drawable.ic_calendar_month),
    GMAIL("Gmail (lecture)", "Liste vos mails récents et non lus. Leur contenu n’est jamais enregistré.", R.drawable.ic_mail),
    SEND("Gmail (envoi)", "Envoyer et répondre depuis Panel. Optionnel.", R.drawable.ic_send, optional = true),
    MODIFY("Gmail (modification)", "Archiver, classer, supprimer et marquer comme lu. Optionnel.", R.drawable.ic_archive, optional = true),
}

private fun Integrations.has(feature: GoogleFeature) = when (feature) {
    GoogleFeature.CALENDAR -> google.features.calendar
    GoogleFeature.GMAIL -> google.features.gmail
    GoogleFeature.SEND -> google.features.send
    GoogleFeature.MODIFY -> google.features.modify
}

/** Google refuse ses pages de connexion dans une application : elles s'ouvrent sur le site, déjà connecté. */
@Composable
fun GoogleFeatures(features: List<GoogleFeature>) {
    val container = LocalContainer.current
    val context = LocalContext.current
    val linked = LocalIntegrations.current
    val run = rememberQuickAction()
    val shown = features.filter { feature ->
        feature == GoogleFeature.CALENDAR || linked.google.gmailEnabled && (!feature.optional || linked.google.features.gmail)
    }
    val connect = { run { context.openSignedIn(container) } }
    // Retour du navigateur : ce qui vient d'être autorisé s'affiche.
    LifecycleResumeEffect(Unit) {
        run { quietly { container.integrations.reloadGoogle() } }
        onPauseOrDispose { }
    }
    ItemGroup(shown) { feature, place ->
        val on = linked.has(feature)
        PanelListItem(
            feature.label,
            place = place,
            text = feature.help,
            leading = { ShapedIcon(feature.icon) },
            trailing = {
                if (on && !linked.google.needsReauth) PanelIcon(R.drawable.ic_check_circle_filled, "Activé")
                else TextButton(connect) { Text(if (on) "Reconnecter" else "Connecter") }
            },
            onClick = connect,
        )
    }
    Help("Panel s’ouvre dans votre navigateur, déjà connecté à votre compte : connectez-y Google, puis revenez ici.")
}

@Composable
private fun GoogleConnection(linked: Integrations) {
    val container = LocalContainer.current
    val google = linked.google
    var revoking by remember { mutableStateOf(false) }
    if (google.needsReauth) Notice("L’accès à Google a expiré ou a été révoqué : reconnectez-le.")
    google.email?.let { PanelListItem("Compte Google", place = Place(), text = it, leading = { ShapedIcon(R.drawable.ic_account_circle) }) }
    GoogleFeatures(GoogleFeature.entries)
    if (google.linked) SecondaryButton("Révoquer l’accès à Google", { revoking = true }, icon = R.drawable.ic_link_off)
    if (revoking) {
        ConfirmDialog(
            "Révoquer l’accès à Google ?",
            "Panel ne pourra plus lire votre agenda ni vos mails. Vos événements et vos mails ne sont pas supprimés.",
            "Révoquer",
            {
                container.api.post<Ok>("/api/google/revoke")
                container.integrations.reloadGoogle()
            },
            { revoking = false },
            icon = R.drawable.ic_link_off,
        )
    }
}
