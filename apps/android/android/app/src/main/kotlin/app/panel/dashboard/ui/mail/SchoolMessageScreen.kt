package app.panel.dashboard.ui.mail

import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import app.panel.dashboard.PagePrinter
import app.panel.dashboard.R
import app.panel.dashboard.data.model.MessageFolder
import app.panel.dashboard.data.model.School
import app.panel.dashboard.data.model.SchoolMessage
import app.panel.dashboard.domain.capitalized
import app.panel.dashboard.domain.decodeSchoolHtml
import app.panel.dashboard.domain.fmtSchoolDateTime
import app.panel.dashboard.domain.replySubject
import app.panel.dashboard.ui.components.Appear
import app.panel.dashboard.ui.components.FileItem
import app.panel.dashboard.ui.components.ItemGroup
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.LocalIntegrations
import app.panel.dashboard.ui.components.LocalNotify
import app.panel.dashboard.ui.components.Page
import app.panel.dashboard.ui.components.PageColumn
import app.panel.dashboard.ui.components.PanelIcon
import app.panel.dashboard.ui.components.SchoolErrorBox
import app.panel.dashboard.ui.components.SchoolText
import app.panel.dashboard.ui.components.SectionTitle
import app.panel.dashboard.ui.components.SkeletonMessage
import app.panel.dashboard.ui.components.rememberLoader
import app.panel.dashboard.ui.components.rememberQuickAction
import app.panel.dashboard.ui.navigation.LocalNavigator
import app.panel.dashboard.ui.navigation.SchoolComposeRoute
import app.panel.dashboard.ui.navigation.SchoolMessageRoute
import kotlinx.coroutines.launch

@Composable
fun SchoolMessageScreen(route: SchoolMessageRoute) = SchoolMessageReader(route, embedded = false, LocalNavigator.current::back)

/** Message ouvert : en pleine page, ou à côté de la liste ([embedded]). */
@Composable
fun SchoolMessageReader(route: SchoolMessageRoute, embedded: Boolean, onClose: () -> Unit) {
    val school = LocalContainer.current.school
    val readOnly = LocalIntegrations.current.source == School.PRONOTE
    val navigator = LocalNavigator.current
    val loader = rememberLoader("message", route.id, route.sent) { school.message(route.id, route.sent) }
    val message = loader.data
    val error = loader.error
    val reply = {
        navigator.open(
            SchoolComposeRoute(replySubject(message?.subject), message?.from?.id ?: 0, message?.from?.role.orEmpty(), isReply = true),
        )
    }
    val body: @Composable () -> Unit = {
        when {
            message != null -> MessageBody(message, route.sent)
            error != null -> SchoolErrorBox(error, loader::reload)
            else -> SkeletonMessage()
        }
    }
    Box(Modifier.fillMaxSize()) {
        Page(
            if (embedded) "" else "Message",
            onBack = onClose.takeIf { !embedded },
            showBar = !embedded,
            busy = loader.updating,
        ) { padding ->
            PageColumn(padding, spacing = 12.dp) {
                if (embedded) Spacer(Modifier.height(8.dp))
                body()
                Spacer(Modifier.height(72.dp))
            }
        }
        if (message != null && !readOnly) {
            Appear(Modifier.align(Alignment.BottomCenter), rise = 96.dp) {
                ReaderToolbar(
                    // Ni « Envoyés », ni « Brouillons » : l'expéditeur est l'utilisateur.
                    onReply = reply.takeIf { !route.sent },
                    Modifier.padding(16.dp),
                ) { MessageActions(message, route, onClose) }
            }
        }
    }
}

@Composable
private fun MessageBody(message: SchoolMessage, sent: Boolean) {
    val colors = MaterialTheme.colorScheme
    Text(capitalized(message.subject).ifBlank { "(sans objet)" }, style = MaterialTheme.typography.headlineSmallEmphasized)
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        Monogram(message.author(sent).removePrefix("À : "))
        Column {
            Text(message.author(sent).ifBlank { "Expéditeur inconnu" }, style = MaterialTheme.typography.titleMedium)
            Text(fmtSchoolDateTime(message.date), style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant)
        }
    }
    Appear { SchoolText(message.content, Modifier.fillMaxWidth()) }
    if (message.files.isNotEmpty()) {
        SectionTitle("Pièces jointes")
        ItemGroup(message.files) { file, place -> FileItem(file, place) }
    }
}

@Composable
private fun MessageActions(message: SchoolMessage, route: SchoolMessageRoute, onClose: () -> Unit) {
    val container = LocalContainer.current
    val school = container.school
    val edits = LocalMailEdits.current
    val notify = LocalNotify.current
    val activity = LocalActivity.current
    val run = rememberQuickAction()
    val mine = route.sent

    fun change(action: String, done: String) = run {
        school.changeMessages(action, listOf(message.id))
        edits.remove(route.folder, message.id.toString())
        onClose()
        notify(done)
    }
    when {
        route.folder == ARCHIVED -> ToolbarAction(R.drawable.ic_unarchive, "Désarchiver") { change("unarchive", "Message désarchivé.") }
        route.folder == DRAFT -> ToolbarAction(R.drawable.ic_delete, "Supprimer") { change("delete", "Brouillon supprimé.") }
        !mine -> ToolbarAction(R.drawable.ic_archive, "Archiver") { change("archive", "Message archivé.") }
    }
    if (!mine) {
        if (route.folder != ARCHIVED) {
            MoveMenu(route.folder) { target, name ->
                run {
                    school.moveMessages(listOf(message.id), target)
                    edits.remove(route.folder, message.id.toString())
                    onClose()
                    notify("Message déplacé dans « $name ».")
                }
            }
        }
        ToolbarAction(R.drawable.ic_mark_email_unread, "Marquer comme non lu") {
            run {
                school.changeMessages("unread", listOf(message.id))
                edits.setUnread(message.id.toString(), true)
                onClose()
            }
        }
    }
    if (activity != null) {
        ToolbarAction(R.drawable.ic_print, "Imprimer") {
            PagePrinter(activity).printHtml(decodeSchoolHtml(message.content), message.subject.ifBlank { "Message" })
        }
    }
}

/** « Changer de dossier » : boîte de réception et classeurs de l'élève. */
@Composable
private fun MoveMenu(current: String, onMove: (Long, String) -> Unit) {
    val container = LocalContainer.current
    var open by remember { mutableStateOf(false) }
    var folders by remember { mutableStateOf<List<MessageFolder>?>(null) }
    LaunchedEffect(open) {
        if (open && folders == null) launch { runCatching { folders = container.school.messages(RECEIVED).classeurs } }
    }
    Box {
        ToolbarAction(R.drawable.ic_folder, "Changer de dossier") { open = true }
        DropdownMenu(open, { open = false }) {
            val known = folders
            if (known == null) {
                DropdownMenuItem({ Text("Chargement…") }, {}, enabled = false)
            } else {
                (listOf(MessageFolder(0, "Boîte de réception")) + known).forEach { folder ->
                    val here = folder.id.toString() == current || (folder.id == 0L && current == RECEIVED)
                    DropdownMenuItem(
                        { Text(capitalized(folder.libelle)) },
                        {
                            open = false
                            onMove(folder.id, folder.libelle)
                        },
                        leadingIcon = { PanelIcon(if (folder.id == 0L) R.drawable.ic_inbox else R.drawable.ic_folder) },
                        enabled = !here,
                    )
                }
            }
        }
    }
}
