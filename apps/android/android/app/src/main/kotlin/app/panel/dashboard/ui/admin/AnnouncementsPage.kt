package app.panel.dashboard.ui.admin

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import app.panel.dashboard.R
import app.panel.dashboard.data.model.AdminAnnouncement
import app.panel.dashboard.data.model.AdminAnnouncements
import app.panel.dashboard.data.model.AnnouncementLevel
import app.panel.dashboard.data.model.Ok
import app.panel.dashboard.domain.dayOf
import app.panel.dashboard.domain.dueOn
import app.panel.dashboard.domain.fmtDateTime
import app.panel.dashboard.ui.components.ConfirmDialog
import app.panel.dashboard.ui.components.DateField
import app.panel.dashboard.ui.components.DropdownField
import app.panel.dashboard.ui.components.FormError
import app.panel.dashboard.ui.components.ItemGroup
import app.panel.dashboard.ui.components.LoaderContent
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.LocalUser
import app.panel.dashboard.ui.components.MessageBox
import app.panel.dashboard.ui.components.Page
import app.panel.dashboard.ui.components.PageAction
import app.panel.dashboard.ui.components.PageColumn
import app.panel.dashboard.ui.components.PanelField
import app.panel.dashboard.ui.components.PanelListItem
import app.panel.dashboard.ui.components.PanelSheet
import app.panel.dashboard.ui.components.ShapedIcon
import app.panel.dashboard.ui.components.SubmitButton
import app.panel.dashboard.ui.components.plannerState
import app.panel.dashboard.ui.components.rememberAction
import app.panel.dashboard.ui.components.rememberQuickAction
import kotlinx.coroutines.flow.map
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

private const val TITLE_LENGTH = 120
private const val MESSAGE_LENGTH = 2000
private const val PATH = "/api/admin/announcements"
private const val URGENT_TEXT = "Elle s’affichera tout de suite à tous les utilisateurs, qui devront la fermer avec « J’ai compris », " +
    "et restera en bandeau en haut de l’application tant qu’elle est active."
private val STATUSES = mapOf("active" to "Active", "expired" to "Expirée", "inactive" to "Désactivée")
private val LEVELS = AnnouncementLevel.entries.map { it to it.label }

@Composable
fun AnnouncementsPage(onBack: (() -> Unit)?) {
    val api = LocalContainer.current.api
    val unlocked = LocalUser.current.adminUnlocked
    val run = rememberQuickAction()
    var level by rememberSaveable { mutableStateOf<AnnouncementLevel?>(null) }
    val loader = rememberAdminLoader("announcements") { api.get<AdminAnnouncements>(PATH) }
    var opened by rememberSaveable { mutableStateOf<String?>(null) }
    var creating by rememberSaveable { mutableStateOf(false) }
    var editing by remember { mutableStateOf<AdminAnnouncement?>(null) }
    var publishing by remember { mutableStateOf<AdminAnnouncement?>(null) }
    var deleting by remember { mutableStateOf<AdminAnnouncement?>(null) }

    suspend fun setActive(announcement: AdminAnnouncement, active: Boolean) {
        api.patch<Ok>("$PATH/${announcement.id}", buildJsonObject { put("active", active) })
        loader.reload()
    }

    Page(
        "Annonces",
        onBack = onBack,
        floatingAction = { if (unlocked) PageAction("Annonce", R.drawable.ic_add, "Nouvelle annonce") { creating = true } },
        refreshing = loader.refreshing,
        onRefresh = loader::refresh,
        busy = loader.updating,
    ) { padding ->
        PageColumn(padding, Modifier.padding(bottom = 72.dp), spacing = 12.dp) {
            AdminGate {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    DropdownField("Niveau", listOf(null to "Tous niveaux") + LEVELS, level, { level = it })
                    LoaderContent(loader) { data ->
                        val shown = data.announcements.filter { level == null || it.level == level }
                        if (shown.isEmpty()) MessageBox(R.drawable.ic_campaign, "Aucune annonce")
                        ItemGroup(shown) { announcement, place ->
                            PanelListItem(
                                announcement.title,
                                place = place,
                                overline = "${announcement.level.label} · ${STATUSES[announcement.status] ?: announcement.status}",
                                text = announcement.message,
                                leading = { LevelIcon(announcement) },
                                onClick = { opened = announcement.id },
                            )
                        }
                    }
                }
            }
        }
    }
    loader.data?.let { data ->
        data.announcements.find { it.id == opened }?.let { announcement ->
            AnnouncementSheet(
                announcement,
                data.userCount,
                onEdit = { editing = announcement },
                onToggle = {
                    when {
                        announcement.active -> run { setActive(announcement, false) }
                        announcement.level == AnnouncementLevel.URGENT -> publishing = announcement
                        else -> run { setActive(announcement, true) }
                    }
                },
                onDelete = { deleting = announcement },
                onClose = { opened = null },
            )
        }
    }
    if (creating) AnnouncementEditor(null, loader::reload) { creating = false }
    editing?.let { AnnouncementEditor(it, loader::reload) { editing = null } }
    publishing?.let { UrgentDialog({ setActive(it, true) }) { publishing = null } }
    deleting?.let { announcement ->
        ConfirmDialog(
            "Supprimer définitivement cette annonce ?",
            "« ${announcement.title} » : le nombre de lectures sera perdu. Cette action est irréversible.",
            "Supprimer",
            {
                api.delete<Ok>("$PATH/${announcement.id}")
                opened = null
                loader.reload()
            },
            { deleting = null },
        )
    }
}

@Composable
private fun UrgentDialog(onConfirm: suspend () -> Unit, onClose: () -> Unit) = ConfirmDialog(
    "Publier cette annonce urgente ?",
    URGENT_TEXT,
    "Publier",
    onConfirm,
    onClose,
    destructive = false,
    icon = R.drawable.ic_notification_important,
)

@Composable
private fun LevelIcon(announcement: AdminAnnouncement) {
    val colors = MaterialTheme.colorScheme
    val icon = when (announcement.level) {
        AnnouncementLevel.URGENT -> R.drawable.ic_notification_important
        AnnouncementLevel.IMPORTANT -> R.drawable.ic_warning
        AnnouncementLevel.INFO -> R.drawable.ic_campaign
    }
    when {
        !announcement.isShown -> ShapedIcon(icon, container = colors.surfaceContainerHighest, content = colors.onSurfaceVariant)
        announcement.level == AnnouncementLevel.URGENT -> ShapedIcon(icon, container = colors.errorContainer, content = colors.onErrorContainer)
        announcement.level == AnnouncementLevel.IMPORTANT -> ShapedIcon(icon, container = colors.tertiaryContainer, content = colors.onTertiaryContainer)
        else -> ShapedIcon(icon)
    }
}

@Composable
private fun AnnouncementSheet(
    announcement: AdminAnnouncement,
    userCount: Int,
    onEdit: () -> Unit,
    onToggle: () -> Unit,
    onDelete: () -> Unit,
    onClose: () -> Unit,
) = PanelSheet(onClose, announcement.title, "${announcement.level.label} · ${STATUSES[announcement.status] ?: announcement.status}") {
    val zone = plannerState().zone
    Text(announcement.message, style = MaterialTheme.typography.bodyLarge)
    Column {
        Fact("Publiée le ${fmtDateTime(announcement.createdAt, zone)}${announcement.createdByName?.let { " par $it" }.orEmpty()}")
        Fact(
            announcement.expiresAt?.let { "${if (announcement.status == "expired") "Expirée" else "Expire"} le ${fmtDateTime(it, zone)}" }
                ?: "Sans date d’expiration",
        )
        val reads = announcement.readCount
        Fact(if (reads == 0) "Lue par aucun utilisateur" else "Lue par $reads utilisateur${if (reads > 1) "s" else ""} sur $userCount")
    }
    val actions = listOf(
        Triple("Modifier", R.drawable.ic_edit, onEdit),
        if (announcement.active) Triple("Désactiver", R.drawable.ic_visibility_off, onToggle) else Triple("Réactiver", R.drawable.ic_visibility, onToggle),
        Triple("Supprimer", R.drawable.ic_delete, onDelete),
    )
    ItemGroup(actions) { (label, icon, run), place -> PanelListItem(label, place = place, leading = { ShapedIcon(icon) }, onClick = run) }
}

/** Nouvelle annonce, ou modification de [announcement]. */
@Composable
private fun AnnouncementEditor(announcement: AdminAnnouncement?, onSaved: () -> Unit, onClose: () -> Unit) {
    val api = LocalContainer.current.api
    val zone = plannerState().zone
    val action = rememberAction()
    var title by remember { mutableStateOf(announcement?.title.orEmpty()) }
    var message by remember { mutableStateOf(announcement?.message.orEmpty()) }
    var level by remember { mutableStateOf(announcement?.level ?: AnnouncementLevel.INFO) }
    var expires by remember { mutableStateOf(announcement?.expiresAt?.let { dayOf(it, zone) }) }
    var confirming by remember { mutableStateOf(false) }
    // Devient une annonce urgente visible : même confirmation qu'à la création.
    val becomesUrgent = level == AnnouncementLevel.URGENT && announcement?.active != false &&
        !(announcement?.level == AnnouncementLevel.URGENT && announcement.isShown)

    suspend fun save() {
        val body = buildJsonObject {
            put("title", title.trim())
            put("message", message.trim())
            put("level", level.id)
            put("expiresAt", expires?.let { dueOn(it, zone) })
        }
        if (announcement == null) api.post<JsonObject>(PATH, body) else api.patch<Ok>("$PATH/${announcement.id}", body)
        onSaved()
        onClose()
    }

    PanelSheet(
        onClose,
        if (announcement == null) "Nouvelle annonce" else "Modifier l’annonce",
        "Affichée à tous les utilisateurs à leur prochaine ouverture de Panel, jusqu’à ce qu’ils la ferment.",
    ) {
        PanelField("Titre", title, { title = it.take(TITLE_LENGTH) })
        PanelField("Message", message, { message = it.take(MESSAGE_LENGTH) }, singleLine = false, minLines = 4)
        DropdownField("Niveau", LEVELS, level, { level = it })
        DateField("Expiration (facultatif)", expires, { expires = it }, canClear = true, min = plannerState().today)
        FormError(action.error)
        SubmitButton(
            if (announcement == null) "Publier" else "Enregistrer",
            { if (becomesUrgent) confirming = true else action.run { save() } },
            Modifier.fillMaxWidth(),
            action.busy,
            title.isNotBlank() && message.isNotBlank(),
        )
    }
    if (confirming) UrgentDialog({ save() }) { confirming = false }
}
