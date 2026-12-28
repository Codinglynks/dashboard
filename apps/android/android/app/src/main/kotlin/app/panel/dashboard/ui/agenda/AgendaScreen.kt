package app.panel.dashboard.ui.agenda

import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.FloatingToolbarDefaults
import androidx.compose.material3.HorizontalFloatingToolbar
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import app.panel.dashboard.R
import app.panel.dashboard.domain.AgendaPeriods
import app.panel.dashboard.domain.capitalized
import app.panel.dashboard.domain.fmtDayLong
import app.panel.dashboard.ui.components.Appear
import app.panel.dashboard.ui.components.ChoiceGroup
import app.panel.dashboard.ui.components.ItemGroup
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.LocalIntegrations
import app.panel.dashboard.ui.components.Notice
import app.panel.dashboard.ui.components.Page
import app.panel.dashboard.ui.components.PagePadding
import app.panel.dashboard.ui.components.PanelIcon
import app.panel.dashboard.ui.components.PanelSheet
import app.panel.dashboard.ui.components.SchoolReauthNotice
import app.panel.dashboard.ui.components.SwitchItem
import app.panel.dashboard.ui.components.Tone
import app.panel.dashboard.ui.components.plannerState
import app.panel.dashboard.ui.navigation.LocalNavigator
import app.panel.dashboard.ui.navigation.SettingsSectionRoute
import app.panel.dashboard.ui.tasks.SuggestionsSheet
import app.panel.dashboard.ui.tasks.coursesIssueText
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlinx.coroutines.launch

private val VIEWS = listOf(1 to "Jour", 3 to "3 jours", 7 to "Semaine")
private val MONTH = DateTimeFormatter.ofPattern("MMMM", Locale.FRENCH)
private val MONTH_YEAR = DateTimeFormatter.ofPattern("MMMM yyyy", Locale.FRENCH)

/** Place de la barre flottante, laissée libre sous la grille. */
private val ToolbarSpace = 96.dp

private fun periodTitle(days: List<LocalDate>): String {
    val first = days.first()
    val last = days.last()
    return capitalized(
        when {
            days.size == 1 -> fmtDayLong(first)
            first.month == last.month -> MONTH_YEAR.format(first)
            else -> "${MONTH.format(first)} – ${MONTH_YEAR.format(last)}"
        },
    )
}

/** Couches affichées : cours, agenda Google et tâches d'office ; avec une école, les créneaux libres rempliraient les trous. */
@Composable
private fun agendaView(): AgendaView {
    val linked = LocalIntegrations.current
    val chosen by LocalContainer.current.preferences.layers.collectAsStateWithLifecycle()
    val hasSchool = linked.school.linked
    return remember(linked, chosen) {
        val available = buildList {
            if (hasSchool) add(Layer.COURSES)
            if (linked.google.hasCalendar) add(Layer.EVENT)
            // Sans Google Agenda, les créneaux libres sont calculés avec les cours.
            if (hasSchool || linked.google.hasCalendar) add(Layer.SLOT)
            add(Layer.TASK)
        }
        val shown = available.filter { chosen.layers[it.id] ?: (it != Layer.SLOT || !hasSchool) }.toSet()
        AgendaView(available, shown, linked.google.canPlan, linked.schoolReady)
    }
}

@Composable
fun AgendaScreen() {
    val container = LocalContainer.current
    val planner = plannerState()
    val zone = planner.zone
    val today = planner.today
    val view = agendaView()
    val model = viewModel { AgendaModel(container) }
    var focus by rememberSaveable { mutableStateOf(today.toString()) }
    var layersOpen by rememberSaveable { mutableStateOf(false) }
    var suggesting by rememberSaveable { mutableStateOf(false) }
    var removing by rememberSaveable { mutableStateOf(false) }
    var selected by remember { mutableStateOf<AgendaBlock?>(null) }
    val scope = rememberCoroutineScope()

    BoxWithConstraints {
        // Sans choix enregistré : la semaine sur tablette, trois jours sur téléphone.
        val auto = if (maxWidth >= 840.dp) 7 else 3
        var days by rememberSaveable { mutableIntStateOf(container.preferences.agendaDays.takeIf { it > 0 } ?: auto) }
        val periods = remember(days, today) { AgendaPeriods(days, today) }
        val pager = key(days) { rememberPagerState(periods.pageOf(LocalDate.parse(focus))) { AgendaPeriods.COUNT } }
        val shown = periods.of(pager.settledPage)
        val mondays = mondaysOf(shown)
        LaunchedEffect(shown) { focus = (if (today in shown) today else shown.first()).toString() }
        LaunchedEffect(mondays, view, zone) { model.need(mondays, view, zone) }
        val reload = {
            model.reload(mondays, view, zone)
            scope.launch { container.planner.syncRevisions(force = true) }
            Unit
        }

        Page(
            periodTitle(periods.of(pager.currentPage)),
            large = false,
            actions = { IconButton({ layersOpen = true }) { PanelIcon(R.drawable.ic_tune, "Couches affichées") } },
            refreshing = model.refreshing,
            busy = !model.refreshing && mondays.any { monday -> model.week(monday).let { it != null && it.reading > 0 } },
            onRefresh = { model.refresh(mondays, view, zone) },
            header = {
                ChoiceGroup(
                    VIEWS,
                    days,
                    {
                        days = it
                        container.preferences.agendaDays = it
                    },
                    Modifier.padding(horizontal = PagePadding),
                )
            },
        ) { padding ->
            Column(Modifier.fillMaxSize().padding(top = padding.calculateTopPadding())) {
                Notices(model, mondays, view, zone, reload) { removing = true }
                Box(Modifier.weight(1f)) {
                    val hour = with(LocalDensity.current) { HourHeight.roundToPx() }
                    // Ouvert un peu avant le début des cours.
                    val scroll = rememberScrollState((hour * 7.6f).toInt())
                    val bottom = PaddingValues(bottom = ToolbarSpace)
                    Row(Modifier.fillMaxSize()) {
                        Column {
                            Spacer(Modifier.width(AxisWidth).height(DayHeaderHeight))
                            HourAxis(scroll, bottom)
                        }
                        key(days) {
                            Appear(Modifier.weight(1f)) {
                                HorizontalPager(pager, beyondViewportPageCount = 0) { page ->
                                    val pageDays = periods.of(page)
                                    val blocks = pageBlocks(model, pageDays, view, zone)
                                    val awaited = blocks.isEmpty() && mondaysOf(pageDays).any { model.week(it).isAwaited }
                                    Column {
                                        Row(Modifier.fillMaxWidth()) {
                                            pageDays.forEach { DayHeader(it, it == today, Modifier.weight(1f)) }
                                        }
                                        DayColumns(pageDays, blocks, awaited, zone, scroll, bottom) { selected = it }
                                    }
                                }
                            }
                        }
                    }
                    PeriodToolbar(
                        onPrevious = { scope.launch { pager.animateScrollToPage(pager.currentPage - 1) } },
                        onToday = { scope.launch { pager.animateScrollToPage(periods.pageOf(today)) } },
                        onNext = { scope.launch { pager.animateScrollToPage(pager.currentPage + 1) } },
                        onSuggest = { suggesting = true }.takeIf { view.canPlan },
                        modifier = Modifier.align(Alignment.BottomCenter).padding(bottom = 16.dp),
                    )
                }
            }
        }
        selected?.let { block -> BlockSheet(block, { selected = null }, reload) }
        if (suggesting) SuggestionsSheet({ suggesting = false }, reload)
        if (removing) CancelledCoursesSheet(model, mondays, zone, { removing = false }, reload)
        if (layersOpen) LayersSheet(view) { layersOpen = false }
    }
}

@Composable
private fun pageBlocks(model: AgendaModel, days: List<LocalDate>, view: AgendaView, zone: ZoneId): List<AgendaBlock> {
    val tasks = plannerState().tasks
    val sessions = remember(tasks, days) { tasks.orEmpty().filter { it.isSessionOn(days, zone) } }
    return mondaysOf(days).flatMap { model.week(it)?.blocks(view, sessions, zone).orEmpty() }.distinctBy { it.key }
}

@Composable
private fun PeriodToolbar(
    onPrevious: () -> Unit,
    onToday: () -> Unit,
    onNext: () -> Unit,
    onSuggest: (() -> Unit)?,
    modifier: Modifier,
) {
    val content: @Composable () -> Unit = {
        IconButton(onPrevious) { PanelIcon(R.drawable.ic_chevron_left, "Période précédente") }
        TextButton(onToday) { Text("Aujourd’hui") }
        IconButton(onNext) { PanelIcon(R.drawable.ic_chevron_right, "Période suivante") }
    }
    if (onSuggest == null) {
        HorizontalFloatingToolbar(expanded = true, modifier = modifier) { content() }
    } else {
        HorizontalFloatingToolbar(
            expanded = true,
            floatingActionButton = {
                FloatingToolbarDefaults.VibrantFloatingActionButton(onSuggest) {
                    PanelIcon(R.drawable.ic_auto_awesome, "Proposer des créneaux")
                }
            },
            modifier = modifier,
        ) { content() }
    }
}

@Composable
private fun Notices(
    model: AgendaModel,
    mondays: List<LocalDate>,
    view: AgendaView,
    zone: ZoneId,
    onRetry: () -> Unit,
    onCancelled: () -> Unit,
) {
    val linked = LocalIntegrations.current
    val navigator = LocalNavigator.current
    val weeks = mondays.mapNotNull(model::week)
    Column(Modifier.animateContentSize().padding(horizontal = PagePadding), Arrangement.spacedBy(8.dp)) {
        weeks.firstNotNullOfOrNull { it.error }?.let {
            Notice("Agenda : $it", Modifier.padding(top = 8.dp), Tone.ERROR, action = "Réessayer", onAction = onRetry)
        }
        when {
            !linked.school.linked || Layer.COURSES !in view.shown -> Unit
            linked.school.needsReauth -> SchoolReauthNotice(Modifier.padding(top = 8.dp))
            !view.coursesReady -> Notice(
                "Choisissez l’élève dans les paramètres pour afficher l’emploi du temps.",
                Modifier.padding(top = 8.dp),
                action = "Paramètres",
                onAction = { navigator.open(SettingsSectionRoute("connexions")) },
            )
            else -> weeks.firstNotNullOfOrNull { it.coursesError }?.let {
                Notice("Cours : $it", Modifier.padding(top = 8.dp), action = "Réessayer", onAction = onRetry)
            }
        }
        if (Layer.SLOT in view.shown) {
            val issue = weeks.firstNotNullOfOrNull { it.slots?.coursesIssue }
            val error = weeks.firstNotNullOfOrNull { it.slotsError }
            when {
                issue != null -> Notice(coursesIssueText(issue, zone), Modifier.padding(top = 8.dp), action = "Réessayer", onAction = onRetry)
                error != null -> Notice("Créneaux libres : $error", Modifier.padding(top = 8.dp), action = "Réessayer", onAction = onRetry)
            }
        }
        val cancelled = weeks.sumOf { it.cancelled.size }
        if (cancelled > 0) {
            Notice(
                if (cancelled > 1) "$cancelled cours annulés sont encore dans Google Agenda." else "1 cours annulé est encore dans Google Agenda.",
                Modifier.padding(top = 8.dp),
                Tone.INFO,
                icon = R.drawable.ic_event_busy,
                action = "Voir",
                onAction = onCancelled,
            )
        }
    }
}

@Composable
private fun LayersSheet(view: AgendaView, onClose: () -> Unit) {
    val preferences = LocalContainer.current.preferences
    PanelSheet(onClose, "Couches affichées") {
        ItemGroup(view.available) { layer, place ->
            SwitchItem(layer.label, layer in view.shown, { preferences.setLayer(layer.id, it) }, place = place)
        }
    }
}
