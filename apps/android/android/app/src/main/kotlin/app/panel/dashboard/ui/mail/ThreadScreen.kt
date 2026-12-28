package app.panel.dashboard.ui.mail

import androidx.activity.compose.LocalActivity
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.dp
import app.panel.dashboard.PagePrinter
import app.panel.dashboard.R
import app.panel.dashboard.data.model.MailMessage
import app.panel.dashboard.data.model.MailThreadDetail
import app.panel.dashboard.data.model.Mailbox
import app.panel.dashboard.data.model.Ok
import app.panel.dashboard.data.model.Task
import app.panel.dashboard.data.repo.encode
import app.panel.dashboard.data.repo.quietly
import app.panel.dashboard.domain.GMAIL_INBOX
import app.panel.dashboard.domain.GMAIL_TRASH
import app.panel.dashboard.domain.GMAIL_UNREAD
import app.panel.dashboard.domain.LabelChange
import app.panel.dashboard.domain.firstAddress
import app.panel.dashboard.domain.fmtDateTime
import app.panel.dashboard.domain.moveChange
import app.panel.dashboard.domain.replySubject
import app.panel.dashboard.ui.components.Appear
import app.panel.dashboard.ui.components.ErrorBox
import app.panel.dashboard.ui.components.ItemGroup
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.LocalIntegrations
import app.panel.dashboard.ui.components.LocalNotify
import app.panel.dashboard.ui.components.Page
import app.panel.dashboard.ui.components.PageColumn
import app.panel.dashboard.ui.components.PanelIcon
import app.panel.dashboard.ui.components.PanelListItem
import app.panel.dashboard.ui.components.SectionTitle
import app.panel.dashboard.ui.components.ShapedIcon
import app.panel.dashboard.ui.components.SkeletonMessage
import app.panel.dashboard.ui.components.plannerState
import app.panel.dashboard.ui.components.rememberDownloader
import app.panel.dashboard.ui.components.rememberLoader
import app.panel.dashboard.ui.components.rememberQuickAction
import app.panel.dashboard.ui.navigation.LocalNavigator
import app.panel.dashboard.ui.navigation.MailComposeRoute
import app.panel.dashboard.ui.navigation.MailThreadRoute
import app.panel.dashboard.ui.theme.card
import java.util.Locale
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

@Serializable
private class MailTask(val task: Task, val created: Boolean = true)

private val MailMessage.author get() = fromName ?: fromAddr ?: "Expéditeur inconnu"

@Composable
fun MailThreadScreen(route: MailThreadRoute) = ThreadReader(route, embedded = false, LocalNavigator.current::back)

/** Conversation Gmail : un bloc par message, le dernier et les non lus dépliés. */
@Composable
fun ThreadReader(route: MailThreadRoute, embedded: Boolean, onClose: () -> Unit) {
    val api = LocalContainer.current.api
    val google = LocalIntegrations.current.google
    val navigator = LocalNavigator.current
    val edits = LocalMailEdits.current
    var asking by remember { mutableStateOf<MailPermission?>(null) }
    val loader = rememberLoader("thread", route.id, route.label) {
        api.get<MailThreadDetail>("/api/gmail/threads/${encode(route.id)}?label=${encode(route.label)}")
    }
    val thread = loader.data
    val error = loader.error
    LaunchedEffect(thread) {
        if (thread == null) return@LaunchedEffect
        // Une conversation ouverte est lue ; sans l'autorisation, à l'écran seulement.
        edits.setUnread(route.id, false)
        if (google.features.modify && thread.messages.any { it.unread }) {
            quietly { api.modifyThread(route.id, LabelChange(remove = listOf(GMAIL_UNREAD))) }
        }
    }
    // Réponse envoyée depuis cette page : elle s'ajoute à la conversation.
    LaunchedEffect(edits.stale) { if (edits.stale && thread != null) loader.reload() }
    val reply = {
        val last = thread?.messages?.lastOrNull()
        when {
            last == null -> Unit
            !google.features.send -> asking = MailPermission.SEND
            else -> navigator.open(
                MailComposeRoute((if (last.sent) firstAddress(last.to) else last.replyTo).orEmpty(), replySubject(thread.subject), last.id),
            )
        }
    }
    Box(Modifier.fillMaxSize()) {
        Page(if (embedded) "" else "Conversation", onBack = onClose.takeIf { !embedded }, showBar = !embedded, busy = loader.updating) { padding ->
            PageColumn(padding, spacing = 12.dp) {
                if (embedded) Spacer(Modifier.height(8.dp))
                when {
                    thread != null -> ThreadBody(thread)
                    error != null -> ErrorBox(error, loader::reload)
                    else -> SkeletonMessage()
                }
                Spacer(Modifier.height(72.dp))
            }
        }
        if (thread != null) {
            Appear(Modifier.align(Alignment.BottomCenter), rise = 96.dp) {
                ReaderToolbar(reply, Modifier.padding(16.dp)) {
                    ThreadActions(thread, route, { asking = MailPermission.MODIFY }, onClose)
                }
            }
        }
    }
    asking?.let { PermissionDialog(it) { asking = null } }
}

@Composable
private fun ThreadBody(thread: MailThreadDetail) {
    val zone = plannerState().zone
    val several = thread.messages.size > 1
    val toggled = remember { mutableStateMapOf<String, Boolean>() }
    val download = rememberDownloader()
    Text(thread.subject?.ifBlank { null } ?: "(sans objet)", style = MaterialTheme.typography.headlineSmallEmphasized)
    thread.messages.forEachIndexed { index, message ->
        val open = toggled[message.id] ?: (!several || message === thread.messages.last() || message.unread)
        Appear(index = index) {
            MessageCard(message, open, message.date?.let { fmtDateTime(it, zone) }.orEmpty()) {
                if (several) toggled[message.id] = !open
            }
        }
    }
    val files = thread.messages.flatMap { message -> message.attachments.map { message.id to it } }
    if (files.isNotEmpty()) {
        SectionTitle("Pièces jointes")
        ItemGroup(files) { (message, file), place ->
            PanelListItem(
                file.name,
                place = place,
                text = fileSize(file.size),
                leading = { ShapedIcon(R.drawable.ic_attach_file) },
                trailing = { PanelIcon(R.drawable.ic_download, "Télécharger") },
                onClick = { download("/api/gmail/messages/${encode(message)}/attachments/${encode(file.partId)}", file.name) },
            )
        }
    }
}

private fun fileSize(bytes: Long): String? = when {
    bytes <= 0 -> null
    bytes < 1_000_000 -> "${maxOf(1, bytes / 1000)} ko"
    else -> "%.1f Mo".format(Locale.FRENCH, bytes / 1_000_000.0)
}

@Composable
private fun MessageCard(message: MailMessage, open: Boolean, date: String, onToggle: () -> Unit) = Surface(
    onClick = onToggle,
    modifier = Modifier.fillMaxWidth().semantics { stateDescription = if (open) "Déplié" else "Replié" },
    shape = RoundedCornerShape(24.dp),
    color = MaterialTheme.colorScheme.card,
) {
    Column(Modifier.padding(16.dp), Arrangement.spacedBy(12.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            Monogram(message.author)
            Column(Modifier.weight(1f)) {
                Text(message.author, style = MaterialTheme.typography.titleMedium)
                Text(date, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        AnimatedVisibility(open) { MailHtml(message.html, Modifier.fillMaxWidth()) }
    }
}

@Composable
private fun RowScope.ThreadActions(thread: MailThreadDetail, route: MailThreadRoute, onForbidden: () -> Unit, onClose: () -> Unit) {
    val container = LocalContainer.current
    val api = container.api
    val canModify = LocalIntegrations.current.google.features.modify
    val edits = LocalMailEdits.current
    val notify = LocalNotify.current
    val activity = LocalActivity.current
    val run = rememberQuickAction()
    // Dossiers et réponse attendue : ceux de la liste d'où vient la conversation.
    val mailbox = rememberLoader("gmail", route.label) { api.get<Mailbox>("/api/gmail/threads?label=${encode(route.label)}") }
    val labels = mailbox.data?.labels.orEmpty()
    val listed = mailbox.data?.list?.threads?.find { it.id == thread.id }
    val current = labels.find { it.id == route.label }
    val received = thread.messages.lastOrNull { !it.sent } ?: thread.messages.last()

    fun change(change: LabelChange, done: String) {
        if (!canModify) return onForbidden()
        run {
            api.modifyThread(thread.id, change)
            edits.remove(route.label, thread.id)
            onClose()
            notify(done)
        }
    }
    when {
        route.label == GMAIL_TRASH ->
            ToolbarAction(R.drawable.ic_inbox, "Restaurer") { change(moveChange(current, GMAIL_INBOX), "Conversation restaurée.") }
        GMAIL_INBOX in thread.labelIds ->
            ToolbarAction(R.drawable.ic_archive, "Archiver") { change(LabelChange(remove = listOf(GMAIL_INBOX)), "Conversation archivée.") }
        else ->
            ToolbarAction(R.drawable.ic_unarchive, "Désarchiver") { change(LabelChange(listOf(GMAIL_INBOX)), "Conversation désarchivée.") }
    }
    if (route.label != GMAIL_TRASH) {
        ToolbarAction(R.drawable.ic_delete, "Supprimer") { change(LabelChange(listOf(GMAIL_TRASH)), "Conversation mise à la corbeille.") }
    }
    ToolbarAction(R.drawable.ic_task_alt, "Créer une tâche") {
        run {
            val result = api.post<MailTask>("/api/gmail/messages/${encode(received.id)}/task")
            container.planner.apply(result.task)
            notify(if (result.created) "Tâche créée." else "Une tâche existe déjà pour ce mail.")
        }
    }

    var menu by remember { mutableStateOf(false) }
    var moving by remember { mutableStateOf(false) }
    Box {
        ToolbarAction(R.drawable.ic_more_vert, "Autres actions") { menu = true }
        DropdownMenu(menu, { menu = false }) {
            @Composable
            fun entry(text: String, icon: Int, onClick: () -> Unit) = DropdownMenuItem(
                { Text(text) },
                {
                    menu = false
                    onClick()
                },
                leadingIcon = { PanelIcon(icon) },
            )
            entry("Marquer comme non lu", R.drawable.ic_mark_email_unread) {
                if (!canModify) {
                    onForbidden()
                } else {
                    run {
                        api.modifyThread(thread.id, LabelChange(listOf(GMAIL_UNREAD)), received.id)
                        edits.setUnread(thread.id, true)
                        onClose()
                    }
                }
            }
            entry("Changer de dossier", R.drawable.ic_folder) { moving = true }
            if (listed?.reply != null || listed?.replyDismissed == true) {
                val needed = listed.replyDismissed
                entry(if (needed) "Remettre à répondre" else "Pas de réponse à donner", R.drawable.ic_reply) {
                    run {
                        api.post<Ok>("/api/gmail/threads/${encode(thread.id)}/reply", buildJsonObject { put("needed", needed) })
                        notify(if (needed) "Mail de nouveau à répondre." else "Mail retiré des mails à répondre.")
                        mailbox.reload()
                        edits.stale = true
                    }
                }
            }
            if (activity != null) {
                entry("Imprimer", R.drawable.ic_print) {
                    PagePrinter(activity).printHtml(thread.messages.joinToString("<hr>") { it.html }, thread.subject ?: "Mail")
                }
            }
        }
        DropdownMenu(moving, { moving = false }) {
            labels.filter { it.kind == "inbox" || it.kind == "user" }.forEach { label ->
                DropdownMenuItem(
                    { Text(label.name) },
                    {
                        moving = false
                        change(moveChange(current, label.id), "Conversation déplacée.")
                    },
                    leadingIcon = { PanelIcon(labelIcon(label.kind)) },
                    enabled = label.id != route.label,
                )
            }
        }
    }
}
