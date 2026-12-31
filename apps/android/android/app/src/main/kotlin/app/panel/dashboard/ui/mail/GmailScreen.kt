package app.panel.dashboard.ui.mail

import androidx.annotation.DrawableRes
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.AlertDialog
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
import app.panel.dashboard.data.api.PanelApi
import app.panel.dashboard.data.model.GoogleStatus
import app.panel.dashboard.data.model.MailLabel
import app.panel.dashboard.data.model.Mailbox
import app.panel.dashboard.data.model.Ok
import app.panel.dashboard.data.repo.encode
import app.panel.dashboard.data.repo.quietly
import app.panel.dashboard.domain.GMAIL_INBOX
import app.panel.dashboard.domain.LabelChange
import app.panel.dashboard.domain.fmtListDate
import app.panel.dashboard.domain.searchable
import app.panel.dashboard.ui.components.ErrorBox
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.LocalIntegrations
import app.panel.dashboard.ui.components.LocalNotify
import app.panel.dashboard.ui.components.MessageBox
import app.panel.dashboard.ui.components.Notice
import app.panel.dashboard.ui.components.Page
import app.panel.dashboard.ui.components.PageAction
import app.panel.dashboard.ui.components.PagePadding
import app.panel.dashboard.ui.components.PanelIcon
import app.panel.dashboard.ui.components.Place
import app.panel.dashboard.ui.components.SkeletonList
import app.panel.dashboard.ui.components.plannerState
import app.panel.dashboard.ui.components.rememberLoader
import app.panel.dashboard.ui.components.rememberQuickAction
import app.panel.dashboard.ui.home.replyDetails
import app.panel.dashboard.ui.navigation.LocalNavigator
import app.panel.dashboard.ui.navigation.MailComposeRoute
import app.panel.dashboard.ui.navigation.MailThreadRoute
import app.panel.dashboard.ui.navigation.SettingsSectionRoute
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray

@DrawableRes
fun labelIcon(kind: String) = when (kind) {
    "inbox" -> R.drawable.ic_inbox
    "sent" -> R.drawable.ic_send
    "archive" -> R.drawable.ic_archive
    "trash" -> R.drawable.ic_delete
    else -> R.drawable.ic_folder
}

suspend fun PanelApi.modifyThread(thread: String, change: LabelChange, message: String? = null) {
    post<Ok>(
        "/api/gmail/threads/${encode(thread)}/modify",
        buildJsonObject {
            putJsonArray("add") { change.add.forEach { add(it) } }
            putJsonArray("remove") { change.remove.forEach { add(it) } }
            message?.let { put("messageId", it) }
        },
    )
}

private class GmailNotice(val title: String, val text: String, val action: String? = null)

private fun gmailNotice(google: GoogleStatus): GmailNotice? = when {
    !google.enabled -> GmailNotice("Google n’est pas configuré", "L’intégration Google (Gmail) n’est pas activée sur cette instance.")
    !google.gmailEnabled -> GmailNotice("Gmail n’est pas disponible", "Gmail est désactivé sur cette instance.")
    !google.linked || !google.features.gmail -> GmailNotice(
        "Gmail n’est pas connecté",
        "Autorisez l’accès à Gmail dans les paramètres pour afficher vos mails ici.",
        "Connecter Gmail",
    )
    google.needsReauth -> GmailNotice(
        "Connexion Google expirée",
        "La connexion à Google a expiré : reconnectez-la dans les paramètres.",
        "Reconnecter Google",
    )
    else -> null
}

@Composable
fun GmailScreen(onBack: (() -> Unit)?) {
    val google = LocalIntegrations.current.google
    val navigator = LocalNavigator.current
    val notice = gmailNotice(google)
    if (notice != null) {
        Page("Gmail", onBack = onBack) { padding ->
            MessageBox(
                R.drawable.ic_mail,
                notice.title,
                Modifier.padding(padding),
                notice.text,
                notice.action,
                { navigator.open(SettingsSectionRoute("connexions")) },
            )
        }
        return
    }
    var label by rememberSaveable { mutableStateOf(GMAIL_INBOX) }
    var selected by rememberSaveable { mutableStateOf<String?>(null) }
    val open = selected
    MailPanes(
        list = { wide ->
            ThreadList(
                label,
                {
                    label = it
                    selected = null
                },
                selected = open.takeIf { wide },
                onOpen = { if (wide) selected = it else navigator.open(MailThreadRoute(it, label)) },
                onBack = onBack,
            )
        },
        reader = open?.let { id -> { ThreadReader(MailThreadRoute(id, label), embedded = true) { selected = null } } },
    )
}

@Composable
private fun ThreadList(label: String, onLabel: (String) -> Unit, selected: String?, onOpen: (String) -> Unit, onBack: (() -> Unit)?) {
    val container = LocalContainer.current
    val api = container.api
    val google = LocalIntegrations.current.google
    val navigator = LocalNavigator.current
    val edits = LocalMailEdits.current
    val notify = LocalNotify.current
    val run = rememberQuickAction()
    val zone = plannerState().zone
    var search by rememberSaveable { mutableStateOf("") }
    var searching by rememberSaveable { mutableStateOf(false) }
    var labels by remember { mutableStateOf(emptyList<MailLabel>()) }
    var asking by rememberSaveable { mutableStateOf<MailPermission?>(null) }
    var syncing by remember { mutableStateOf(false) }
    val loader = rememberLoader("gmail", label) { api.get<Mailbox>("/api/gmail/threads?label=${encode(label)}") }
    val list = loader.data?.list
    LaunchedEffect(loader.data) {
        loader.data?.let {
            labels = it.labels
            edits.settle(label)
            // L'IA reliée analyse les mails par petits groupes ; la liste est remplacée après chacun.
            if (it.list.analysisPending) quietly {
                val next = api.post<Mailbox>("/api/gmail/replies/analyze")
                if (next.list.label == label) loader.data = next
            }
            // IA sans clé : l'application analyse les mails elle-même, au rythme permis par OVHcloud.
            if (it.list.keylessPending) quietly {
                val next = container.keyless.analyzeNext()
                if (next?.list?.label == label) loader.data = next
            }
        }
    }
    LaunchedEffect(edits.stale) {
        if (edits.stale) {
            edits.stale = false
            loader.reload()
        }
    }

    Page(
        "Gmail",
        subtitle = google.email,
        onBack = onBack,
        actions = {
            IconButton({
                searching = !searching
                search = ""
            }) { PanelIcon(R.drawable.ic_search, "Rechercher") }
        },
        floatingAction = {
            PageAction("Mail", R.drawable.ic_edit, "Nouveau mail") {
                if (google.features.send) navigator.open(MailComposeRoute()) else asking = MailPermission.SEND
            }
        },
        refreshing = syncing,
        busy = loader.updating && !syncing,
        // Relit Google directement, sans passer par le cache du serveur ni celui de l'appareil.
        onRefresh = {
            syncing = true
            run {
                try {
                    loader.data = api.post<Mailbox>("/api/gmail/sync", buildJsonObject { put("label", label) })
                } finally {
                    syncing = false
                }
            }
        },
        header = {
            LabelChips(labels, label, onLabel)
            AnimatedVisibility(searching) {
                SearchField(search, { search = it }, Modifier.fillMaxWidth().padding(horizontal = PagePadding))
            }
        },
    ) { padding ->
        val query = searchable(search.trim())
        val threads = list?.threads.orEmpty()
            .filterNot { edits.isRemoved(label, it.id) }
            .filter { query.isEmpty() || query in searchable("${it.author} ${it.subject}") }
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
            if (list?.lastStatus == "error") {
                item("sync") { Notice("La dernière synchronisation a échoué.", Modifier.padding(bottom = 8.dp)) }
            }
            when {
                list == null && error != null -> item("error") { ErrorBox(error, loader::reload) }
                list == null -> item("loading") { SkeletonList(Modifier.animateItem(), 8) }
                threads.isEmpty() -> item("empty") {
                    if (query.isEmpty()) {
                        MessageBox(R.drawable.ic_inbox, "Ce dossier est vide")
                    } else {
                        MessageBox(R.drawable.ic_search, "Aucun mail trouvé")
                    }
                }
            }
            itemsIndexed(threads, { _, thread -> thread.id }) { index, thread ->
                val details = thread.reply?.let { replyDetails(it, zone) }
                MailRow(
                    author = thread.author.orEmpty(),
                    subject = thread.subject.orEmpty(),
                    date = thread.date?.let { fmtListDate(it, zone) }.orEmpty(),
                    unread = edits.isUnread(thread.id, thread.unread),
                    place = Place(index, threads.size),
                    onClick = { onOpen(thread.id) },
                    modifier = Modifier.animateItem(),
                    selected = thread.id == selected,
                    hasFiles = thread.hasAttachments,
                    count = thread.messageCount,
                    badge = details?.let { listOf("À répondre", it.first).filter(String::isNotBlank).joinToString(" • ") },
                    badgeUrgent = details?.second == true,
                    swipeLabel = "Archiver".takeIf { label == GMAIL_INBOX },
                    onSwipe = {
                        if (!google.features.modify) {
                            asking = MailPermission.MODIFY
                        } else {
                            run {
                                api.modifyThread(thread.id, LabelChange(remove = listOf(GMAIL_INBOX)))
                                edits.remove(label, thread.id)
                                notify("Conversation archivée.")
                            }
                        }
                    },
                )
            }
        }
    }
    asking?.let { PermissionDialog(it) { asking = null } }
}

@Composable
private fun LabelChips(labels: List<MailLabel>, selected: String, onSelect: (String) -> Unit) = Row(
    Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = PagePadding),
    Arrangement.spacedBy(8.dp),
) {
    labels.ifEmpty { listOf(MailLabel(GMAIL_INBOX, "Boîte de réception", "inbox")) }.forEach { label ->
        FilterChip(
            selected = label.id == selected,
            onClick = { onSelect(label.id) },
            label = { Text(label.name) },
            leadingIcon = { PanelIcon(labelIcon(label.kind), modifier = Modifier.size(FilterChipDefaults.IconSize)) },
        )
    }
}

enum class MailPermission(val title: String, val text: String) {
    SEND(
        "L’envoi de mails n’est pas activé",
        "Autorisez « Gmail (envoi) » dans les paramètres pour envoyer des mails et y répondre.",
    ),
    MODIFY(
        "La modification des mails n’est pas activée",
        "Autorisez « Gmail (modification) » dans les paramètres pour archiver, déplacer, supprimer et marquer vos mails.",
    ),
}

/** Autorisation Google qui manque pour l'action demandée. */
@Composable
fun PermissionDialog(permission: MailPermission, onClose: () -> Unit) {
    val navigator = LocalNavigator.current
    AlertDialog(
        onDismissRequest = onClose,
        icon = { PanelIcon(R.drawable.ic_lock) },
        title = { Text(permission.title) },
        text = { Text(permission.text) },
        confirmButton = {
            TextButton({
                onClose()
                navigator.open(SettingsSectionRoute("connexions"))
            }) { Text("Ouvrir les paramètres") }
        },
        dismissButton = { TextButton(onClose) { Text("Fermer") } },
    )
}
