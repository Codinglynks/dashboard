package app.panel.dashboard.ui.admin

import androidx.compose.foundation.layout.fillMaxWidth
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
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import app.panel.dashboard.R
import app.panel.dashboard.data.model.AdminInvitation
import app.panel.dashboard.data.model.AdminInvitations
import app.panel.dashboard.data.model.AdminLink
import app.panel.dashboard.data.model.Ok
import app.panel.dashboard.data.model.Role
import app.panel.dashboard.domain.fmtDateTime
import app.panel.dashboard.ui.components.ChoiceGroup
import app.panel.dashboard.ui.components.ConfirmDialog
import app.panel.dashboard.ui.components.FormError
import app.panel.dashboard.ui.components.ItemGroup
import app.panel.dashboard.ui.components.LoaderContent
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.MessageBox
import app.panel.dashboard.ui.components.Notice
import app.panel.dashboard.ui.components.Page
import app.panel.dashboard.ui.components.PageAction
import app.panel.dashboard.ui.components.PageColumn
import app.panel.dashboard.ui.components.PanelField
import app.panel.dashboard.ui.components.PanelListItem
import app.panel.dashboard.ui.components.PanelSheet
import app.panel.dashboard.ui.components.SubmitButton
import app.panel.dashboard.ui.components.plannerState
import app.panel.dashboard.ui.components.rememberAction
import app.panel.dashboard.ui.components.rememberLoader
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

private const val NOTE_LENGTH = 120
private const val INVITATION_HOURS = 72

@Composable
fun InvitationsPage(onBack: (() -> Unit)?) {
    val api = LocalContainer.current.api
    val zone = plannerState().zone
    val loader = rememberLoader("admin", "invitations") { api.get<AdminInvitations>("/api/admin/invitations") }
    var inviting by rememberSaveable { mutableStateOf(false) }
    var link by remember { mutableStateOf<AdminLink?>(null) }
    var revoking by remember { mutableStateOf<AdminInvitation?>(null) }
    Page(
        "Invitations",
        onBack = onBack,
        floatingAction = { PageAction("Inviter", R.drawable.ic_add, "Inviter quelqu’un") { inviting = true } },
        refreshing = loader.refreshing,
        onRefresh = loader::refresh,
        busy = loader.updating,
    ) { padding ->
        PageColumn(padding, Modifier.padding(bottom = 72.dp), spacing = 12.dp) {
            LoaderContent(loader) { data ->
                if (data.invitations.isEmpty()) {
                    MessageBox(R.drawable.ic_link, "Aucune invitation en attente")
                    return@LoaderContent
                }
                ItemGroup(data.invitations, key = { it.id }) { invitation, place ->
                    PanelListItem(
                        invitation.title,
                        place = place,
                        text = "Expire le ${fmtDateTime(invitation.expiresAt, zone)}",
                        trailing = { TextButton({ revoking = invitation }) { Text("Révoquer") } },
                    )
                }
            }
        }
    }
    if (inviting) {
        InviteSheet(
            onCreated = {
                inviting = false
                link = it
                loader.reload()
            },
            onClose = { inviting = false },
        )
    }
    link?.let { LinkDialog("Lien d’invitation", it) { link = null } }
    revoking?.let { invitation ->
        ConfirmDialog(
            "Révoquer ce lien ?",
            "${invitation.title} : le lien déjà transmis ne marchera plus.",
            "Révoquer",
            {
                api.delete<Ok>("/api/admin/invitations/${invitation.id}")
                loader.reload()
            },
            { revoking = null },
        )
    }
}

private val AdminInvitation.title
    get() = if (kind == "reset") {
        "Réinitialisation — ${targetUserName ?: "compte"}"
    } else {
        "Invitation ${role.label.lowercase()}${if (note.isNullOrBlank()) "" else " — $note"}"
    }

@Composable
private fun InviteSheet(onCreated: (AdminLink) -> Unit, onClose: () -> Unit) {
    val api = LocalContainer.current.api
    val action = rememberAction()
    var note by rememberSaveable { mutableStateOf("") }
    var role by rememberSaveable { mutableStateOf(Role.USER) }
    PanelSheet(onClose, "Inviter quelqu’un", "Le lien est valable 72 h et ne sert qu’une fois.") {
        PanelField("Note (facultatif, ex. le prénom)", note, { note = it.take(NOTE_LENGTH) }, icon = R.drawable.ic_person, ime = ImeAction.Done)
        ChoiceGroup(ROLE_CHOICES, role, { role = it })
        if (role == Role.ADMIN) Notice("Un administrateur gère tous les comptes. Votre code sera demandé si l’administration est verrouillée.")
        FormError(action.error)
        SubmitButton(
            "Créer le lien",
            {
                action.run {
                    onCreated(
                        api.post(
                            "/api/admin/invitations",
                            buildJsonObject {
                                put("role", role.name.lowercase())
                                if (note.isNotBlank()) put("note", note.trim())
                                put("ttlHours", INVITATION_HOURS)
                            },
                        ),
                    )
                }
            },
            Modifier.fillMaxWidth(),
            action.busy,
        )
    }
}
