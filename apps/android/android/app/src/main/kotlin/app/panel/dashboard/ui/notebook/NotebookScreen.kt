package app.panel.dashboard.ui.notebook

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.calculateEndPadding
import androidx.compose.foundation.layout.calculateStartPadding
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import app.panel.dashboard.R
import app.panel.dashboard.data.api.ApiException
import app.panel.dashboard.data.repo.quietly
import app.panel.dashboard.domain.HomeworkItem
import app.panel.dashboard.domain.NotebookItem
import app.panel.dashboard.domain.capitalized
import app.panel.dashboard.domain.dayPhrase
import app.panel.dashboard.domain.daysBetween
import app.panel.dashboard.domain.fmtDayLong
import app.panel.dashboard.domain.relativeDay
import app.panel.dashboard.ui.components.ChoiceGroup
import app.panel.dashboard.ui.components.ErrorBox
import app.panel.dashboard.ui.components.ItemGroup
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.LocalIntegrations
import app.panel.dashboard.ui.components.MessageBox
import app.panel.dashboard.ui.components.Page
import app.panel.dashboard.ui.components.PageAction
import app.panel.dashboard.ui.components.PagePadding
import app.panel.dashboard.ui.components.PanelIcon
import app.panel.dashboard.ui.components.ReadableWidth
import app.panel.dashboard.ui.components.SchoolReauthNotice
import app.panel.dashboard.ui.components.SectionTitle
import app.panel.dashboard.ui.components.SkeletonList
import app.panel.dashboard.ui.components.plannerState
import app.panel.dashboard.ui.components.rememberLoader
import app.panel.dashboard.ui.components.slideThrough
import app.panel.dashboard.ui.tasks.LocalTaskActions
import app.panel.dashboard.ui.tasks.NotebookRow
import app.panel.dashboard.ui.tasks.TaskAction
import app.panel.dashboard.ui.theme.card
import java.time.LocalDate
import java.time.format.TextStyle
import java.util.Locale
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

private enum class View(val label: String) { UPCOMING("À venir"), DAYS("Par jour") }

/** Jours atteignables de part et d'autre d'aujourd'hui dans la vue par jour. */
private const val RANGE = 180

/** Cahier de textes : devoirs et tâches mélangés, à venir ou jour par jour avec le contenu des séances. */
@Composable
fun NotebookScreen() {
    val container = LocalContainer.current
    val linked = LocalIntegrations.current
    val actions = LocalTaskActions.current
    val planner = plannerState()
    val scope = rememberCoroutineScope()
    var view by rememberSaveable { mutableStateOf(View.UPCOMING) }
    val pager = rememberPagerState(RANGE) { 2 * RANGE + 1 }
    val today = planner.today
    val day = today.plusDays((pager.currentPage - RANGE).toLong())
    val reading = rememberLoader("notebook", linked.schoolReady) {
        coroutineScope {
            launch { container.planner.loadTasks() }
            if (linked.schoolReady) launch { container.planner.loadHomework() }
        }
    }
    val waiting = reading.loading && (planner.tasks == null || (linked.schoolReady && !planner.homeworkLoaded))

    Page(
        "Cahier de texte",
        subtitle = if (waiting && planner.notebook.isEmpty()) "Chargement…" else remaining(planner.notebook, today),
        actions = {
            if (view == View.DAYS && day != today) {
                IconButton({ scope.launch { pager.animateScrollToPage(RANGE) } }) { PanelIcon(R.drawable.ic_today, "Aujourd’hui") }
            }
        },
        floatingAction = {
            PageAction("Tâche", R.drawable.ic_add, "Nouvelle tâche") {
                actions.open(TaskAction.Create(date = day.takeIf { view == View.DAYS }))
            }
        },
        refreshing = reading.refreshing,
        busy = reading.updating,
        onRefresh = {
            reading.refresh()
            if (view == View.DAYS) scope.launch { quietly { container.planner.loadDay(day, force = true) } }
        },
        header = {
            ChoiceGroup(
                View.entries.map { it to it.label },
                view,
                { view = it },
                Modifier.widthIn(max = ReadableWidth).padding(horizontal = PagePadding, vertical = 4.dp),
            )
            AnimatedVisibility(view == View.DAYS) {
                DayStrip(day, today, planner.notebook) { scope.launch { pager.animateScrollToPage(RANGE + it) } }
            }
        },
    ) { padding ->
        val slide = MaterialTheme.motionScheme.defaultSpatialSpec<IntOffset>()
        AnimatedContent(
            view,
            transitionSpec = { slideThrough(targetState > initialState, slide) },
            label = "vue",
        ) { shown ->
            if (shown == View.UPCOMING) {
                Upcoming(padding, reading.error, reading::reload)
            } else {
                HorizontalPager(pager, Modifier.fillMaxSize(), key = { it }) { page ->
                    DayPage(today.plusDays((page - RANGE).toLong()), padding)
                }
            }
        }
    }
}

private fun todo(items: List<NotebookItem>) = items.filter { !it.isDone && (it !is HomeworkItem || it.isHomework) }

private fun remaining(notebook: Map<LocalDate, List<NotebookItem>>, today: LocalDate): String {
    val count = notebook.filterKeys { it >= today }.values.sumOf { todo(it).size }
    return when (count) {
        0 -> "Rien à faire pour le moment"
        1 -> "1 élément à faire"
        else -> "$count éléments à faire"
    }
}

@Composable
private fun listPadding(padding: PaddingValues): PaddingValues {
    val direction = LocalLayoutDirection.current
    return PaddingValues(
        start = padding.calculateStartPadding(direction) + PagePadding,
        end = padding.calculateEndPadding(direction) + PagePadding,
        top = padding.calculateTopPadding(),
        // Place du bouton flottant.
        bottom = padding.calculateBottomPadding() + 96.dp,
    )
}

@Composable
private fun Upcoming(padding: PaddingValues, error: ApiException?, onRetry: () -> Unit) {
    val container = LocalContainer.current
    val linked = LocalIntegrations.current
    val planner = plannerState()
    val today = planner.today
    val (late, coming) = planner.notebook.entries
        .map { it.key to if (it.key < today) it.value.filter { item -> !item.isDone && item !is HomeworkItem } else it.value }
        .filter { (_, items) -> items.any { it !is HomeworkItem || it.isHomework } }
        .partition { it.first < today }
    Box(Modifier.fillMaxSize(), Alignment.TopCenter) {
        LazyColumn(
            Modifier.widthIn(max = ReadableWidth).fillMaxSize(),
            contentPadding = listPadding(padding),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            item("reauth") { SchoolReauthNotice() }
            when {
                late.isNotEmpty() || coming.isNotEmpty() -> Unit
                error != null -> item("error") { ErrorBox(error, onRetry) }
                planner.tasks == null || (linked.schoolReady && !planner.homeworkLoaded) -> item("loading") { SkeletonList(Modifier.animateItem(), 6) }
                else -> item("empty") {
                    MessageBox(
                        R.drawable.ic_celebration,
                        "Rien à faire",
                        text = "Vos devoirs et vos tâches à venir s’affichent ici.",
                    )
                }
            }
            if (late.isNotEmpty()) {
                item("late") {
                    Column(Modifier.animateItem()) {
                        SectionTitle("En retard")
                        ItemGroup(late.flatMap { it.second }, key = { it.key }) { item, place -> NotebookRow(item, place) }
                    }
                }
            }
            items(coming, key = { it.first.toString() }) { (date, items) ->
                // Énoncés lus quand le jour arrive à l'écran.
                LaunchedEffect(date, linked.schoolReady) {
                    if (items.any { it is HomeworkItem }) quietly { container.planner.loadDay(date) }
                }
                Column(Modifier.animateItem()) {
                    SectionTitle(relativeDay(date, planner.zone))
                    val work = items.filter { it !is HomeworkItem || it.isHomework }
                    ItemGroup(work) { item, place -> NotebookRow(item, place) }
                    dayPhrase(work, date, today)?.let {
                        Text(
                            it,
                            Modifier.padding(start = 8.dp, top = 8.dp),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun DayPage(date: LocalDate, padding: PaddingValues) {
    val container = LocalContainer.current
    val linked = LocalIntegrations.current
    val planner = plannerState()
    val items = planner.notebook[date].orEmpty()
    val reading = rememberLoader("day", date, linked.schoolReady) { container.planner.loadDay(date) }
    val (work, sessions) = items.partition { it !is HomeworkItem || it.isHomework }
    // Le contenu de séance d'un cours avec devoir se lit dans le devoir ; il est aussi listé ici.
    val taught = sessions + work.filter { it is HomeworkItem && it.sessionContent.isNotBlank() }
    Box(Modifier.fillMaxSize(), Alignment.TopCenter) {
        LazyColumn(
            Modifier.widthIn(max = ReadableWidth).fillMaxSize(),
            contentPadding = listPadding(padding),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            item("reauth") { SchoolReauthNotice() }
            item("title") { SectionTitle(capitalized(fmtDayLong(date))) }
            val error = reading.error
            when {
                items.isEmpty() && reading.loading -> item("loading") { SkeletonList(Modifier.animateItem()) }
                items.isEmpty() && error != null -> item("error") { ErrorBox(error, reading::reload) }
                items.isEmpty() -> item("empty") {
                    MessageBox(R.drawable.ic_event_available, "Rien ce jour-là", text = "Ni devoir, ni tâche, ni contenu de séance.")
                }
                else -> {
                    item("work") { ItemGroup(work) { item, place -> NotebookRow(item, place) } }
                    if (taught.isNotEmpty()) {
                        item("sessions") {
                            Column {
                                SectionTitle("Contenu des séances")
                                ItemGroup(taught.filterIsInstance<HomeworkItem>()) { item, place -> SessionRow(item, place) }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun DayStrip(selected: LocalDate, today: LocalDate, notebook: Map<LocalDate, List<NotebookItem>>, onSelect: (offset: Int) -> Unit) {
    val offset = daysBetween(today, selected)
    val state = rememberLazyListState((RANGE + offset - 2).coerceAtLeast(0))
    LaunchedEffect(offset) { state.animateScrollToItem((RANGE + offset - 2).coerceAtLeast(0)) }
    LazyRow(state = state, contentPadding = PaddingValues(horizontal = PagePadding, vertical = 4.dp)) {
        items(2 * RANGE + 1, key = { it }) { index ->
            val date = today.plusDays((index - RANGE).toLong())
            val isSelected = date == selected
            val colors = MaterialTheme.colorScheme
            val waiting = todo(notebook[date].orEmpty()).size
            val container by animateColorAsState(
                when {
                    isSelected -> colors.primary
                    date == today -> colors.primaryContainer
                    else -> colors.card
                },
                label = "jour",
            )
            Surface(
                { onSelect(index - RANGE) },
                Modifier.padding(end = 4.dp).width(52.dp).semantics {
                    contentDescription = fmtDayLong(date) + if (waiting > 0) ", $waiting à faire" else ""
                },
                shape = MaterialTheme.shapes.extraLarge,
                color = container,
                contentColor = when {
                    isSelected -> colors.onPrimary
                    date == today -> colors.onPrimaryContainer
                    else -> colors.onSurface
                },
            ) {
                Column(Modifier.padding(vertical = 8.dp), Arrangement.spacedBy(2.dp), Alignment.CenterHorizontally) {
                    Text(
                        date.dayOfWeek.getDisplayName(TextStyle.SHORT, Locale.FRENCH),
                        style = MaterialTheme.typography.labelSmall,
                    )
                    Text(date.dayOfMonth.toString(), style = MaterialTheme.typography.titleMediumEmphasized)
                    Box(
                        Modifier.size(6.dp).background(
                            when {
                                waiting == 0 -> Color.Transparent
                                isSelected -> colors.onPrimary
                                else -> colors.tertiary
                            },
                            CircleShape,
                        ),
                    )
                }
            }
        }
    }
}
