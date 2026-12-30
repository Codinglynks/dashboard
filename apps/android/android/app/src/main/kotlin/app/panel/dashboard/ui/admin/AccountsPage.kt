package app.panel.dashboard.ui.admin

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.role
import androidx.compose.ui.unit.dp
import app.panel.dashboard.R
import app.panel.dashboard.data.model.AdminLink
import app.panel.dashboard.data.model.AdminUser
import app.panel.dashboard.data.model.AdminUsers
import app.panel.dashboard.data.model.Ok
import app.panel.dashboard.data.model.Role
import app.panel.dashboard.domain.fmtDateTime
import app.panel.dashboard.ui.components.ChoiceGroup
import app.panel.dashboard.ui.components.ConfirmDialog
import app.panel.dashboard.ui.components.FormError
import app.panel.dashboard.ui.components.ItemGroup
import app.panel.dashboard.ui.components.LoaderContent
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.LocalUser
import app.panel.dashboard.ui.components.Page
import app.panel.dashboard.ui.components.PageColumn
import app.panel.dashboard.ui.components.PanelIcon
import app.panel.dashboard.ui.components.PanelListItem
import app.panel.dashboard.ui.components.PanelSheet
import app.panel.dashboard.ui.components.Place
import app.panel.dashboard.ui.components.SectionTitle
import app.panel.dashboard.ui.components.ShapedIcon
import app.panel.dashboard.ui.components.Tag
import app.panel.dashboard.ui.components.plannerState
import app.panel.dashboard.ui.components.rememberAction
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

private val PROVIDERS = mapOf("password" to "Mot de passe", "google" to "Google", "ecoledirecte" to "École Directe")
private val ONBOARDING = mapOf(
    "idle" to "Présentation jamais proposée",
    "pending" to "Présentation en cours",
    "completed" to "Présentation terminée",
    "dismissed" to "Présentation quittée",
)

/** Action sur un compte, confirmée avant d'être envoyée. */
private class AccountAction(val title: String, val text: String, val confirm: String, val destructive: Boolean = false, val send: suspend () -> Unit)

@Composable
fun AccountsPage(onBack: (() -> Unit)?) {
    val api = LocalContainer.current.api
    val zone = plannerState().zone
    val me = LocalUser.current
    val loader = rememberAdminLoader("users") { api.get<AdminUsers>("/api/admin/users") }
    var opened by rememberSaveable { mutableStateOf<String?>(null) }
    var asked by remember { mutableStateOf<AccountAction?>(null) }
    var link by remember { mutableStateOf<Pair<String, AdminLink>?>(null) }
    val users = loader.data?.users.orEmpty()
    // Ce compte a forcément accepté la politique en vigueur, sinon Panel ne s'ouvrirait pas : sa version sert de référence.
    val privacyVersion = users.find { it.id == me.id }?.privacyVersion
    Page("Comptes", onBack = onBack, refreshing = loader.refreshing, onRefresh = loader::refresh, busy = loader.updating) { padding ->
        PageColumn(padding, spacing = 12.dp) {
            AdminGate {
                LoaderContent(loader) { data ->
                    ItemGroup(data.users, key = { it.id }) { user, place ->
                        PanelListItem(
                            user.displayName,
                            place = place,
                            overline = listOfNotNull(user.role.label, "Vous".takeIf { user.id == me.id }).joinToString(" · "),
                            text = user.lastSeenAt?.let { "Dernière activité le ${fmtDateTime(it, zone)}" } ?: "Aucune activité enregistrée",
                            leading = {
                                ShapedIcon(if (user.role == Role.ADMIN) R.drawable.ic_admin_panel_settings else R.drawable.ic_person)
                            },
                            trailing = {
                                if (user.active) PanelIcon(R.drawable.ic_chevron_right) else ErrorTag("Désactivé")
                            },
                            onClick = { opened = user.id },
                        )
                    }
                }
            }
        }
    }
    users.find { it.id == opened }?.let { user ->
        AccountSheet(
            user,
            isMe = user.id == me.id,
            privacyDue = user.privacyVersion == null || user.privacyVersion != privacyVersion,
            onAsk = { asked = it },
            onLink = { link = "Réinitialisation — ${user.displayName}" to it },
            onClose = { opened = null },
        )
    }
    asked?.let { action ->
        ConfirmDialog(
            action.title,
            action.text,
            action.confirm,
            {
                action.send()
                loader.reload()
            },
            { asked = null },
            action.destructive,
        )
    }
    link?.let { (title, value) -> LinkDialog(title, value) { link = null } }
}

@Composable
private fun AccountSheet(
    user: AdminUser,
    isMe: Boolean,
    privacyDue: Boolean,
    onAsk: (AccountAction) -> Unit,
    onLink: (AdminLink) -> Unit,
    onClose: () -> Unit,
) = PanelSheet(onClose, user.displayName, if (isMe) "${user.role.label} · Vous" else user.role.label) {
    val api = LocalContainer.current.api
    val zone = plannerState().zone
    val path = "/api/admin/users/${user.id}"
    val name = user.displayName
    val linkAction = rememberAction()
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (!user.active) ErrorTag("Désactivé")
        Tag(ONBOARDING[user.onboardingStatus] ?: user.onboardingStatus)
        if (privacyDue) ErrorTag("Confidentialité à accepter")
    }
    Column {
        Fact("Créé le ${fmtDateTime(user.createdAt, zone)}")
        Fact(user.lastSeenAt?.let { "Dernière activité le ${fmtDateTime(it, zone)}" } ?: "Aucune activité enregistrée")
        Fact(
            user.privacyAcceptedAt?.let {
                "Politique de confidentialité acceptée le ${fmtDateTime(it, zone)} (version ${user.privacyVersion ?: "inconnue"})"
            } ?: "Politique de confidentialité jamais acceptée",
        )
    }
    SectionTitle("Méthodes de connexion")
    if (user.identities.isEmpty()) Fact("Aucune méthode de connexion")
    ItemGroup(user.identities) { identity, place ->
        val provider = PROVIDERS[identity.provider] ?: identity.provider
        PanelListItem(
            provider,
            place = place,
            text = identity.label,
            trailing = {
                IconButton({
                    onAsk(
                        AccountAction("Délier « $provider » ?", "$name ne pourra plus se connecter de cette façon. Ses sessions seront fermées.", "Délier", true) {
                            api.delete<Ok>("$path/identities/${identity.id}")
                        },
                    )
                }) { PanelIcon(R.drawable.ic_link_off, "Délier $provider") }
            },
        )
    }
    if (isMe) return@PanelSheet

    SectionTitle("Rôle")
    ChoiceGroup(
        ROLE_CHOICES,
        user.role,
        { role ->
            if (role != user.role) {
                onAsk(
                    AccountAction("Changer le rôle de $name ?", "Nouveau rôle : ${role.label.lowercase()}. Ses sessions seront fermées.", "Changer") {
                        api.patch<Ok>("$path/role", buildJsonObject { put("role", role.name.lowercase()) })
                    },
                )
            }
        },
    )

    SectionTitle("Actions")
    FormError(linkAction.error)
    val actions = buildList {
        if (user.active) {
            add(
                "Réinitialiser la présentation" to AccountAction("Relancer la présentation pour $name ?", "Elle s’affichera à sa prochaine visite.", "Relancer") {
                    api.post<Ok>("$path/onboarding/reset")
                },
            )
            if (user.privacyVersion != null) {
                add(
                    "Réafficher la confidentialité" to AccountAction("Réafficher la politique de confidentialité à $name ?", "Il faudra l’accepter de nouveau pour continuer.", "Réafficher") {
                        api.post<Ok>("$path/privacy/reset")
                    },
                )
            }
            add(
                "Désactiver" to AccountAction("Désactiver $name ?", "Ses sessions seront fermées.", "Désactiver", true) { api.post<Ok>("$path/deactivate") },
            )
        } else {
            add("Réactiver" to AccountAction("Réactiver $name ?", "Ce compte pourra de nouveau se connecter.", "Réactiver") { api.post<Ok>("$path/reactivate") })
        }
        add(
            "Supprimer définitivement" to AccountAction(
                "Supprimer définitivement le compte de $name ?",
                "Toutes ses données (tâches, notes, mails, agenda, photo, méthodes de connexion) seront effacées. Cette action est irréversible.",
                "Supprimer définitivement",
                true,
            ) { api.delete<Ok>(path) },
        )
    }
    Column(verticalArrangement = Arrangement.spacedBy(ListItemDefaults.SegmentedGap)) {
        PanelListItem(
            "Lien de mot de passe",
            text = "Valable 24 h. Une fois utilisé, il efface aussi la double authentification.",
            place = Place(0, actions.size + 1),
            enabled = !linkAction.busy,
            onClick = { linkAction.run { onLink(api.post("$path/reset-password")) } },
        )
        ItemGroup(actions) { (label, action), place ->
            PanelListItem(label, place = Place(place.index + 1, place.count + 1), onClick = { onAsk(action) })
        }
    }
}

@Composable
internal fun Fact(text: String) = Text(
    text,
    style = MaterialTheme.typography.bodyMedium,
    color = MaterialTheme.colorScheme.onSurfaceVariant,
)

@Composable
internal fun ErrorTag(text: String) =
    Tag(text, container = MaterialTheme.colorScheme.errorContainer, content = MaterialTheme.colorScheme.onErrorContainer)
