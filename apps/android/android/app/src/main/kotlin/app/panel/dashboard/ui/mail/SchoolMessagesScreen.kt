package app.panel.dashboard.ui.mail

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import app.panel.dashboard.R
import app.panel.dashboard.data.model.MessageFolder
import app.panel.dashboard.data.model.School
import app.panel.dashboard.data.model.SchoolMessage
import app.panel.dashboard.data.model.SchoolMessages
import app.panel.dashboard.domain.capitalized
import app.panel.dashboard.domain.fmtSchoolListDate
import app.panel.dashboard.domain.searchable
import app.panel.dashboard.ui.components.BusyLabel
import app.panel.dashboard.ui.components.ConfirmDialog
import app.panel.dashboard.ui.components.FormError
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.LocalIntegrations
import app.panel.dashboard.ui.components.LocalNotify
import app.panel.dashboard.ui.components.MessageBox
import app.panel.dashboard.ui.components.Page
import app.panel.dashboard.ui.components.PageAction
import app.panel.dashboard.ui.components.PagePadding
import app.panel.dashboard.ui.components.PanelField
import app.panel.dashboard.ui.components.PanelIcon
import app.panel.dashboard.ui.components.Place
import app.panel.dashboard.ui.components.SchoolErrorBox
import app.panel.dashboard.ui.components.SchoolNotLinked
import app.panel.dashboard.ui.components.SchoolReauthNotice
import app.panel.dashboard.ui.components.SkeletonList
import app.panel.dashboard.ui.components.plannerState
import app.panel.dashboard.ui.components.rememberAction
import app.panel.dashboard.ui.components.rememberLoader
import app.panel.dashboard.ui.components.rememberQuickAction
import app.panel.dashboard.ui.navigation.LocalNavigator
import app.panel.dashboard.ui.navigation.SchoolComposeRoute
import app.panel.dashboard.ui.navigation.SchoolMessageRoute

const val RECEIVED = "received"
const val SENT = "sent"
const val ARCHIVED = "archived"
const val DRAFT = "draft"

/** Dossiers de la messagerie ; un classeur créé par l'élève est désigné par son numéro. */
private val FOLDERS = listOf(
    Triple(RECEIVED, "Boîte de réception", R.drawable.ic_inbox),
    Triple(SENT, "Envoyés", R.drawable.ic_send),
    Triple(ARCHIVED, "Archivés", R.drawable.ic_archive),
    Triple(DRAFT, "Brouillons", R.drawable.ic_draft),
)

private fun SchoolMessages.of(folder: String): List<SchoolMessage> = when (folder) {
    SENT -> messages.sent
    ARCHIVED -> messages.archived
    DRAFT -> messages.draft
    else -> messages.received
}

fun SchoolMessage.author(sentByUser: Boolean): String = if (sentByUser) {
    "À : " + to.joinToString(", ") { it.label }.ifBlank { "—" }
} else {
    from?.label.orEmpty()
}

@Composable
fun SchoolMessagesScreen() {
    val linked = LocalIntegrations.current
    val navigator = LocalNavigator.current
    if (!linked.school.linked) {
        Page("Messagerie", onBack = navigator::back) { SchoolNotLinked("vos messages", Modifier.padding(it)) }
        return
    }
    var folder by rememberSaveable { mutableStateOf(RECEIVED) }
    var selected by rememberSaveable { mutableStateOf<Long?>(null) }
    val open = selected
    MailPanes(
        list = { wide ->
            FolderPane(
                folder,
                {
                    folder = it
                    selected = null
                },
                selected = open.takeIf { wide },
                onOpen = { message ->
                    val sent = folder == SENT || folder == DRAFT
                    if (wide) selected = message.id else navigator.open(SchoolMessageRoute(message.id, folder, sent))
                },
            )
        },
        reader = open?.let { id ->
            { SchoolMessageReader(SchoolMessageRoute(id, folder, folder == SENT || folder == DRAFT), embedded = true) { selected = null } }
        },
    )
}

@Composable
private fun FolderPane(folder: String, onFolder: (String) -> Unit, selected: Long?, onOpen: (SchoolMessage) -> Unit) {
    val container = LocalContainer.current
    val linked = LocalIntegrations.current
    val navigator = LocalNavigator.current
    val edits = LocalMailEdits.current
    val run = rememberQuickAction()
    val notify = LocalNotify.current
    val zone = plannerState().zone
    // Pronote : lecture seule, ni classeurs ni archivage.
    val readOnly = linked.source == School.PRONOTE
    var search by rememberSaveable { mutableStateOf("") }
    var searching by rememberSaveable { mutableStateOf(false) }
    var folders by remember { mutableStateOf(emptyList<MessageFolder>()) }
    var dialog by remember { mutableStateOf<FolderDialog?>(null) }

    val loader = rememberLoader("messages", folder, linked.schoolReady) {
        val binder = folder.toLongOrNull()
        container.school.messages(if (binder == null) folder else RECEIVED, binder ?: 0)
    }
    LaunchedEffect(loader.data) {
        loader.data?.let {
            folders = it.classeurs
            edits.settle(folder)
        }
    }
    LaunchedEffect(edits.stale) {
        if (edits.stale) {
            edits.stale = false
            loader.reload()
        }
    }
    val binder = folders.find { it.id.toString() == folder }

    Page(
        "Messagerie",
        subtitle = linked.source.label,
        onBack = navigator::back,
        actions = {
            IconButton({
                searching = !searching
                search = ""
            }) { PanelIcon(R.drawable.ic_search, "Rechercher") }
            if (!readOnly) FolderMenu(binder) { dialog = it }
        },
        floatingAction = {
            if (!readOnly) {
                PageAction("Message", R.drawable.ic_edit, "Nouveau message") { navigator.open(SchoolComposeRoute()) }
            }
        },
        refreshing = loader.refreshing,
        busy = loader.updating,
        onRefresh = loader::refresh,
        header = {
            FolderChips(folder, folders, if (readOnly) setOf(RECEIVED, SENT) else null, onFolder)
            AnimatedVisibility(searching) {
                SearchField(search, { search = it }, Modifier.fillMaxWidth().padding(horizontal = PagePadding))
            }
        },
    ) { padding ->
        val query = searchable(search.trim())
        val messages = loader.data?.of(folder).orEmpty()
            .filterNot { edits.isRemoved(folder, it.id.toString()) }
            .filter { query.isEmpty() || query in searchable("${it.subject} ${it.from?.label} ${it.to.joinToString { p -> p.label }}") }
        val error = loader.error
        LazyColumn(
            Modifier.fillMaxWidth(),
            contentPadding = PaddingValues(
                start = PagePadding,
                end = PagePadding,
                top = padding.calculateTopPadding() + 8.dp,
                bottom = padding.calculateBottomPadding() + 96.dp,
            ),
            verticalArrangement = Arrangement.spacedBy(ListItemDefaults.SegmentedGap),
        ) {
            item("reauth") { SchoolReauthNotice(Modifier.padding(bottom = 8.dp)) }
            when {
                loader.data == null && error != null -> item("error") { SchoolErrorBox(error, loader::reload) }
                loader.data == null -> item("loading") { SkeletonList(Modifier.animateItem(), 8) }
                messages.isEmpty() -> item("empty") {
                    when {
                        query.isNotEmpty() -> MessageBox(R.drawable.ic_search, "Aucun message trouvé")
                        else -> MessageBox(R.drawable.ic_inbox, "Ce dossier est vide")
                    }
                }
            }
            itemsIndexed(messages, { _, message -> message.id }) { index, message ->
                val mine = folder == SENT || folder == DRAFT
                val canArchive = !readOnly && !mine && folder != ARCHIVED
                MailRow(
                    author = message.author(mine),
                    subject = capitalized(message.subject),
                    date = fmtSchoolListDate(message.date, zone),
                    unread = !mine && edits.isUnread(message.id.toString(), !message.read),
                    place = Place(index, messages.size),
                    onClick = {
                        edits.setUnread(message.id.toString(), false)
                        onOpen(message)
                    },
                    modifier = Modifier.animateItem(),
                    selected = message.id == selected,
                    hasFiles = message.files.isNotEmpty(),
                    swipeLabel = "Archiver".takeIf { canArchive },
                    onSwipe = {
                        run {
                            container.school.changeMessages("archive", listOf(message.id))
                            edits.remove(folder, message.id.toString())
                            notify("Message archivé.")
                        }
                    },
                )
            }
        }
    }

    when (val current = dialog) {
        null -> Unit
        is FolderDialog.Name -> FolderNameDialog(current.folder, { dialog = null }) {
            dialog = null
            loader.reload()
        }
        is FolderDialog.Delete -> ConfirmDialog(
            "Supprimer le dossier",
            "« ${current.folder.libelle} » sera supprimé.",
            "Supprimer",
            {
                container.school.deleteFolder(current.folder.id)
                dialog = null
                onFolder(RECEIVED)
            },
            { dialog = null },
            icon = R.drawable.ic_delete,
        )
    }
}

@Composable
private fun FolderChips(selected: String, binders: List<MessageFolder>, only: Set<String>?, onSelect: (String) -> Unit) = Row(
    Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = PagePadding),
    Arrangement.spacedBy(8.dp),
) {
    val all = FOLDERS.filter { only == null || it.first in only } +
        binders.map { Triple(it.id.toString(), capitalized(it.libelle), R.drawable.ic_folder) }
    all.forEach { (id, name, icon) ->
        FilterChip(
            selected = id == selected,
            onClick = { onSelect(id) },
            label = { Text(name) },
            leadingIcon = { PanelIcon(icon, modifier = Modifier.size(FilterChipDefaults.IconSize)) },
        )
    }
}

private sealed interface FolderDialog {
    /** Nouveau dossier, ou nouveau nom de [folder]. */
    data class Name(val folder: MessageFolder?) : FolderDialog
    data class Delete(val folder: MessageFolder) : FolderDialog
}

@Composable
private fun FolderMenu(folder: MessageFolder?, onOpen: (FolderDialog) -> Unit) {
    var open by remember { mutableStateOf(false) }
    IconButton({ open = true }) { PanelIcon(R.drawable.ic_more_vert, "Gérer les dossiers") }
    DropdownMenu(open, { open = false }) {
        @Composable
        fun entry(text: String, icon: Int, dialog: FolderDialog) = DropdownMenuItem(
            { Text(text) },
            {
                open = false
                onOpen(dialog)
            },
            leadingIcon = { PanelIcon(icon) },
        )
        entry("Nouveau dossier", R.drawable.ic_create_new_folder, FolderDialog.Name(null))
        if (folder != null) {
            entry("Renommer « ${folder.libelle} »", R.drawable.ic_edit, FolderDialog.Name(folder))
            entry("Supprimer « ${folder.libelle} »", R.drawable.ic_delete, FolderDialog.Delete(folder))
        }
    }
}

@Composable
private fun FolderNameDialog(folder: MessageFolder?, onClose: () -> Unit, onDone: () -> Unit) {
    val school = LocalContainer.current.school
    var name by rememberSaveable { mutableStateOf(folder?.libelle.orEmpty()) }
    val action = rememberAction()
    val save = {
        if (name.isNotBlank()) {
            action.run {
                if (folder == null) school.createFolder(name.trim()) else school.renameFolder(folder.id, name.trim())
                onDone()
            }
        }
    }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text(if (folder == null) "Nouveau dossier" else "Renommer le dossier") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                PanelField("Nom du dossier", name, { name = it.take(60) }, onDone = save)
                FormError(action.error)
            }
        },
        confirmButton = { TextButton(save, enabled = name.isNotBlank() && !action.busy) { BusyLabel("Enregistrer", action.busy) } },
        dismissButton = { TextButton(onClose) { Text("Annuler") } },
    )
}
