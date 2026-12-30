package app.panel.dashboard.ui.admin

import android.net.Uri
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import app.panel.dashboard.R
import app.panel.dashboard.data.model.AuditEntry
import app.panel.dashboard.data.model.AuditLog
import app.panel.dashboard.data.model.LogEntry
import app.panel.dashboard.data.model.LogPage
import app.panel.dashboard.data.model.SyncStatuses
import app.panel.dashboard.data.repo.encode
import app.panel.dashboard.domain.fmtDateTime
import app.panel.dashboard.ui.components.DropdownField
import app.panel.dashboard.ui.components.ErrorBox
import app.panel.dashboard.ui.components.FormError
import app.panel.dashboard.ui.components.ItemGroup
import app.panel.dashboard.ui.components.Loader
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.LocalUser
import app.panel.dashboard.ui.components.MessageBox
import app.panel.dashboard.ui.components.Page
import app.panel.dashboard.ui.components.PagePadding
import app.panel.dashboard.ui.components.PanelField
import app.panel.dashboard.ui.components.PanelIcon
import app.panel.dashboard.ui.components.PanelListItem
import app.panel.dashboard.ui.components.PanelSheet
import app.panel.dashboard.ui.components.Place
import app.panel.dashboard.ui.components.ReadableWidth
import app.panel.dashboard.ui.components.SecondaryButton
import app.panel.dashboard.ui.components.SectionTitle
import app.panel.dashboard.ui.components.ShapedIcon
import app.panel.dashboard.ui.components.SkeletonList
import app.panel.dashboard.ui.components.SubmitButton
import app.panel.dashboard.ui.components.Tag
import app.panel.dashboard.ui.components.plannerState
import app.panel.dashboard.ui.components.rememberAction
import app.panel.dashboard.ui.theme.page
import kotlinx.serialization.json.JsonNull

private val CATEGORIES = listOf("" to "Toutes catégories", "auth" to "Connexions", "sync" to "Synchros", "server" to "Erreurs serveur", "admin" to "Admin")
private val LOG_LEVELS = listOf("" to "Tous niveaux", "info" to "info", "warn" to "warn", "error" to "error")
private val METHODS = listOf(
    "" to "Toutes méthodes",
    "password" to "Mot de passe",
    "google" to "Google",
    "ecoledirecte" to "École Directe",
    "bootstrap" to "Amorçage",
    "invitation" to "Invitation",
)
private const val EVENT_LENGTH = 64

private fun List<Pair<String, String>>.labelOf(value: String) = find { it.first == value }?.second ?: value

private data class LogFilters(val category: String = "", val level: String = "", val method: String = "", val event: String = "") {
    val labels
        get() = listOfNotNull(
            CATEGORIES.labelOf(category).takeIf { category.isNotEmpty() },
            level.ifEmpty { null },
            METHODS.labelOf(method).takeIf { method.isNotEmpty() },
            event.ifEmpty { null },
        )

    fun path(before: Long? = null) = "/api/admin/logs?limit=50" +
        listOf("category" to category, "level" to level, "method" to method, "event" to event, "before" to before?.toString().orEmpty())
            .filter { it.second.isNotEmpty() }
            .joinToString("") { (name, value) -> "&$name=${Uri.encode(value)}" }
}

/** Liste longue : seules les lignes visibles sont composées. */
@Composable
private fun <T : Any, R> JournalPage(
    title: String,
    onBack: (() -> Unit)?,
    loader: Loader<T>,
    rows: (T) -> List<R>,
    key: (R) -> Any,
    empty: String,
    subtitle: String? = null,
    actions: @Composable RowScope.() -> Unit = {},
    footer: @Composable (T) -> Unit = {},
    row: @Composable (R, Place) -> Unit,
) = Page(
    title,
    subtitle = subtitle,
    onBack = onBack,
    actions = actions,
    refreshing = loader.refreshing,
    onRefresh = loader::refresh,
    busy = loader.updating,
) { padding ->
    if (!LocalUser.current.adminUnlocked) {
        AdminGate(Modifier.padding(padding)) {}
        return@Page
    }
    val data = loader.data
    val error = loader.error
    val items = data?.let(rows).orEmpty()
    Box(Modifier.fillMaxSize(), Alignment.TopCenter) {
        LazyColumn(
            Modifier.widthIn(max = ReadableWidth).fillMaxSize(),
            contentPadding = PaddingValues(
                start = PagePadding,
                end = PagePadding,
                top = padding.calculateTopPadding(),
                bottom = padding.calculateBottomPadding() + 24.dp,
            ),
            verticalArrangement = Arrangement.spacedBy(ListItemDefaults.SegmentedGap),
        ) {
            when {
                data == null && error != null -> item("error") { ErrorBox(error, loader::reload) }
                data == null -> item("loading") { SkeletonList(rows = 8) }
                items.isEmpty() -> item("empty") { MessageBox(R.drawable.ic_description, empty) }
            }
            itemsIndexed(items, { _, item -> key(item) }) { index, item -> row(item, Place(index, items.size)) }
            if (data != null) item("footer") { footer(data) }
        }
    }
}

@Composable
fun LogsPage(onBack: (() -> Unit)?) {
    val api = LocalContainer.current.api
    val zone = plannerState().zone
    val more = rememberAction()
    var filters by remember { mutableStateOf(LogFilters()) }
    // Les mêmes filtres, appliqués de nouveau, relisent les journaux.
    var round by remember { mutableIntStateOf(0) }
    var filtering by rememberSaveable { mutableStateOf(false) }
    var opened by remember { mutableStateOf<LogEntry?>(null) }
    val loader = rememberAdminLoader("logs", filters, round) { api.get<LogPage>(filters.path()) }
    JournalPage(
        "Journaux",
        onBack,
        loader,
        LogPage::logs,
        LogEntry::id,
        "Aucune entrée",
        subtitle = filters.labels.joinToString(" · ").ifEmpty { null },
        actions = { IconButton({ filtering = true }) { PanelIcon(R.drawable.ic_tune, "Filtrer") } },
        footer = { page ->
            Column(Modifier.padding(top = 12.dp), Arrangement.spacedBy(12.dp)) {
                FormError(more.error)
                page.nextBefore?.let { before ->
                    SubmitButton(
                        "Plus ancien",
                        {
                            more.run {
                                val next = api.get<LogPage>(filters.path(before))
                                // Une nouvelle lecture a pu remplacer la liste entre-temps.
                                if (loader.data === page) loader.data = LogPage(page.logs + next.logs, next.nextBefore)
                            }
                        },
                        Modifier.fillMaxWidth(),
                        more.busy,
                    )
                }
            }
        },
    ) { log, place ->
        PanelListItem(
            log.event,
            place = place,
            overline = "${fmtDateTime(log.createdAt, zone)} · ${CATEGORIES.labelOf(log.category)}",
            text = log.summary,
            leading = { LogIcon(log.level) },
            onClick = { opened = log },
        )
    }
    opened?.let { LogSheet(it) { opened = null } }
    if (filtering) {
        FilterSheet(
            filters,
            {
                filters = it
                round++
                filtering = false
            },
            { filtering = false },
        )
    }
}

private val LogEntry.detailText get() = detail?.takeIf { it !is JsonNull }?.toString()
private val LogEntry.summary get() = listOfNotNull(userName, method?.let(METHODS::labelOf), detailText).joinToString(" · ")

@Composable
private fun LogIcon(level: String) {
    val colors = MaterialTheme.colorScheme
    when (level) {
        "error" -> ShapedIcon(R.drawable.ic_error, container = colors.errorContainer, content = colors.onErrorContainer)
        "warn" -> ShapedIcon(R.drawable.ic_warning, container = colors.tertiaryContainer, content = colors.onTertiaryContainer)
        else -> ShapedIcon(R.drawable.ic_info)
    }
}

@Composable
private fun LogSheet(log: LogEntry, onClose: () -> Unit) = PanelSheet(onClose, log.event, fmtDateTime(log.createdAt, plannerState().zone)) {
    val facts = listOfNotNull(
        "Niveau" to log.level,
        "Catégorie" to CATEGORIES.labelOf(log.category),
        log.userName?.let { "Utilisateur" to it },
        log.method?.let { "Méthode" to METHODS.labelOf(it) },
        log.ip?.let { "IP" to it },
    )
    ItemGroup(facts) { (label, value), place -> PanelListItem(value, place = place, overline = label) }
    log.detailText?.let { detail ->
        SectionTitle("Détail")
        SelectionContainer { Text(detail, style = MaterialTheme.typography.bodyMedium, fontFamily = FontFamily.Monospace) }
    }
}

@Composable
private fun FilterSheet(current: LogFilters, onApply: (LogFilters) -> Unit, onClose: () -> Unit) = PanelSheet(onClose, "Filtrer les journaux") {
    var draft by remember { mutableStateOf(current) }
    DropdownField("Catégorie", CATEGORIES, draft.category, { draft = draft.copy(category = it) })
    DropdownField("Niveau", LOG_LEVELS, draft.level, { draft = draft.copy(level = it) })
    DropdownField("Méthode", METHODS, draft.method, { draft = draft.copy(method = it) })
    PanelField(
        "Événement (ex. login_failed)",
        draft.event,
        { draft = draft.copy(event = it.trim().take(EVENT_LENGTH)) },
        capitalization = KeyboardCapitalization.None,
        onDone = { onApply(draft) },
    )
    SubmitButton("Filtrer", { onApply(draft) }, Modifier.fillMaxWidth())
    if (current != LogFilters()) SecondaryButton("Effacer les filtres", { onApply(LogFilters()) }, Modifier.fillMaxWidth())
}

@Composable
fun AuditPage(onBack: (() -> Unit)?) {
    val api = LocalContainer.current.api
    val zone = plannerState().zone
    val loader = rememberAdminLoader("audit") { api.get<AuditLog>("/api/admin/audit?limit=100") }
    JournalPage("Audit", onBack, loader, AuditLog::entries, AuditEntry::id, "Aucune action enregistrée") { entry, place ->
        PanelListItem(
            entry.action,
            place = place,
            overline = fmtDateTime(entry.createdAt, zone),
            text = listOfNotNull(
                "Par ${entry.actorName ?: "—"}",
                entry.targetUserName?.let { "Compte visé : $it" },
                entry.ip,
            ).joinToString(" · "),
        )
    }
}

@Composable
fun SyncPage(onBack: (() -> Unit)?) {
    val api = LocalContainer.current.api
    val zone = plannerState().zone
    val loader = rememberAdminLoader("sync") { api.get<SyncStatuses>("/api/admin/sync-status") }
    JournalPage(
        "Synchronisations",
        onBack,
        loader,
        SyncStatuses::sync,
        { "${it.userId}-${it.kind}" },
        "Aucune synchronisation pour le moment",
    ) { sync, place ->
        val failed = sync.lastStatus == "error"
        PanelListItem(
            sync.userName,
            place = place,
            overline = if (sync.kind == "ecoledirecte") "École Directe" else "Gmail",
            text = listOfNotNull(
                "Dernière synchro : ${sync.lastSyncAt?.let { fmtDateTime(it, zone) } ?: "jamais"}",
                "Erreur : ${sync.lastError ?: "inconnue"}".takeIf { failed },
            ).joinToString("\n"),
            leading = { ShapedIcon(if (sync.kind == "ecoledirecte") R.drawable.ic_school else R.drawable.ic_mail) },
            trailing = if (failed) ({ ErrorTag("Erreur") }) else if (sync.lastStatus == "ok") ({ Tag("OK") }) else null,
        )
    }
}
