package app.panel.dashboard.ui.agenda

import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.panel.dashboard.AppContainer
import app.panel.dashboard.data.api.ApiException
import app.panel.dashboard.data.api.userMessage
import app.panel.dashboard.data.model.CalendarEvent
import app.panel.dashboard.data.model.CalendarEvents
import app.panel.dashboard.data.model.Course
import app.panel.dashboard.data.model.FreeSlots
import app.panel.dashboard.data.model.Section
import app.panel.dashboard.data.model.Slot
import app.panel.dashboard.data.model.Task
import app.panel.dashboard.data.model.Travel
import app.panel.dashboard.data.model.WeekView
import app.panel.dashboard.data.repo.query
import app.panel.dashboard.data.repo.quietly
import app.panel.dashboard.domain.dayOf
import app.panel.dashboard.domain.instantOf
import app.panel.dashboard.domain.mondayOf
import app.panel.dashboard.ui.home.sectionError
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeParseException
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

enum class Layer(val id: String, val label: String) {
    COURSES("courses", "Cours"),
    EVENT("event", "Agenda Google"),
    SLOT("slot", "Créneaux libres"),
    TASK("task", "Tâches planifiées"),
}

/** Couches qui ont un sens avec les comptes reliés, et celles qui sont affichées. */
data class AgendaView(
    val available: List<Layer>,
    val shown: Set<Layer>,
    val canPlan: Boolean,
    val coursesReady: Boolean,
)

enum class BlockKind(val label: String) {
    COURSE("Cours"),
    EVENT("Agenda Google"),
    SLOT("Créneau libre"),
    TASK("Tâche planifiée"),
    TRAVEL("Temps de trajet"),
}

/** Un bloc de la grille. */
data class AgendaBlock(
    val key: String,
    val kind: BlockKind,
    val title: String,
    val start: LocalDateTime,
    val end: LocalDateTime,
    val course: Course? = null,
    val event: CalendarEvent? = null,
    val task: Task? = null,
    val travel: Travel? = null,
)

/** Une semaine lue : chaque source arrive et peut échouer de son côté. */
@Stable
class AgendaWeek {
    var view by mutableStateOf<WeekView?>(null)
    var error by mutableStateOf<String?>(null)
    var courses by mutableStateOf<List<Course>?>(null)
    var coursesError by mutableStateOf<String?>(null)
    var slots by mutableStateOf<FreeSlots?>(null)
    var slotsError by mutableStateOf<String?>(null)
    var travel by mutableStateOf<List<Travel>>(emptyList())

    /** Lectures en cours. */
    var reading by mutableIntStateOf(0)

    /** Cours annulés encore présents dans Google Agenda. */
    var cancelled by mutableStateOf<List<CalendarEvent>>(emptyList())
}

class AgendaModel(private val container: AppContainer) : ViewModel() {
    private val weeks = mutableStateMapOf<LocalDate, AgendaWeek>()
    private val jobs = mutableMapOf<String, Job>()
    var refreshing by mutableStateOf(false)
        private set

    init {
        viewModelScope.launch { container.connectivity.networkReturned.collect { forget() } }
    }

    fun week(monday: LocalDate): AgendaWeek? = weeks[monday]

    /** Lit ce qui manque pour afficher ces semaines avec ces couches. */
    fun need(mondays: List<LocalDate>, view: AgendaView, zone: ZoneId) = mondays.forEach { monday ->
        val week = weeks.getOrPut(monday) { AgendaWeek() }
        once("week", monday) {
            attempt({ week.error = it }) { week.view = container.api.get<WeekView>("/api/dashboard/week?start=$monday") }
        }
        if (view.coursesReady && Layer.COURSES in view.shown) {
            once("courses", monday) {
                attempt({ week.coursesError = it }) { week.courses = container.school.courses(monday, monday.plusDays(6)) }
                if (view.canPlan && week.courses.orEmpty().any { it.isAnnule }) quietly { readCancelled(week, monday, zone) }
            }
        }
        if (Layer.SLOT in view.shown) {
            once("slots", monday) {
                attempt({ week.slotsError = it }) {
                    val section = container.api.get<Section<FreeSlots>>("/api/dashboard/week/slots?start=$monday")
                    week.slots = section.data
                    if (!section.ok) week.slotsError = sectionError(section.error)
                }
            }
        }
        if (view.canPlan && Layer.EVENT in view.shown) {
            once("travel", monday) {
                quietly {
                    val section = container.api.get<Section<List<Travel>>>("/api/dashboard/week/travel?start=$monday")
                    week.travel = section.data.orEmpty()
                }
            }
        }
    }

    private suspend fun readCancelled(week: AgendaWeek, monday: LocalDate, zone: ZoneId) {
        val range = arrayOf("from" to rangeStart(monday, zone), "to" to rangeStart(monday.plusDays(7), zone))
        week.cancelled = container.api.get<CalendarEvents>("/api/calendar/cancelled-courses${query(*range)}").events
    }

    private fun once(what: String, monday: LocalDate, read: suspend () -> Unit) {
        jobs.getOrPut("$what:$monday") {
            val week = weeks.getValue(monday)
            week.reading++
            viewModelScope.launch { read() }.also { job -> job.invokeOnCompletion { week.reading-- } }
        }
    }

    private suspend fun attempt(onError: (String?) -> Unit, read: suspend () -> Unit) {
        try {
            onError(null)
            read()
        } catch (error: ApiException) {
            onError(error.userMessage())
        }
    }

    /** Tout sera relu ; ce qui est affiché reste en attendant. */
    private fun forget() {
        jobs.values.forEach(Job::cancel)
        jobs.clear()
    }

    fun reload(mondays: List<LocalDate>, view: AgendaView, zone: ZoneId) {
        forget()
        weeks.keys.retainAll(mondays.toSet())
        need(mondays, view, zone)
    }

    fun refresh(mondays: List<LocalDate>, view: AgendaView, zone: ZoneId) {
        refreshing = true
        reload(mondays, view, zone)
        val reading = jobs.values.toList()
        viewModelScope.launch {
            try {
                container.planner.syncRevisions(force = true)
                reading.forEach { it.join() }
            } finally {
                refreshing = false
            }
        }
    }
}

/** Rien à montrer encore : ni agenda, ni cours. */
val AgendaWeek?.isAwaited get() = this == null || (reading > 0 && view == null && courses == null)

fun rangeStart(date: LocalDate, zone: ZoneId): String = date.atStartOfDay(zone).toInstant().toString()

/** Heure d'un cours : « AAAA-MM-JJ HH:MM », à l'heure de l'établissement. */
private fun courseTime(value: String): LocalDateTime? = try {
    LocalDateTime.of(LocalDate.parse(value.take(10)), LocalTime.parse(value.drop(11).take(5)))
} catch (_: DateTimeParseException) {
    null
}

/** Blocs d'une semaine, selon les couches affichées. */
fun AgendaWeek.blocks(view: AgendaView, sessions: List<Task>, zone: ZoneId): List<AgendaBlock> = buildList {
    fun local(iso: String) = instantOf(iso).atZone(zone).toLocalDateTime()

    if (Layer.COURSES in view.shown) {
        for (course in courses.orEmpty()) {
            val start = courseTime(course.start_date) ?: continue
            val end = courseTime(course.end_date) ?: continue
            add(AgendaBlock("c${course.id}-${course.start_date}", BlockKind.COURSE, course.subject, start, end, course))
        }
    }
    val drawn = mutableSetOf<String>()
    val sessionEvents = mutableMapOf<String, CalendarEvent>()
    for (event in this@blocks.view?.events?.data.orEmpty()) {
        // Une séance se dessine une fois, à l'heure de Panel ; supprimée de Panel, son événement est ordinaire.
        if (event.taskId != null && event.planId != null && sessions.any { it.id == event.taskId }) {
            sessionEvents[event.taskId] = event
            continue
        }
        if (event.allDay) continue
        event.taskId?.let(drawn::add)
        val isTask = event.taskId != null && event.planId == null
        if ((if (isTask) Layer.TASK else Layer.EVENT) !in view.shown) continue
        val task = this@blocks.view?.scheduledTasks?.find { it.id == event.taskId }
        val kind = if (isTask) BlockKind.TASK else BlockKind.EVENT
        add(AgendaBlock("e${event.id}", kind, event.title, local(event.start), local(event.end), event = event, task = task))
    }
    if (Layer.TASK in view.shown) {
        for (task in this@blocks.view?.scheduledTasks.orEmpty().filter { it.planId == null } + sessions) {
            if (task.scheduledStart == null || task.scheduledEnd == null || task.id in drawn) continue
            add(
                AgendaBlock(
                    "t${task.id}", BlockKind.TASK, task.title, local(task.scheduledStart), local(task.scheduledEnd),
                    task = task, event = sessionEvents[task.id],
                ),
            )
        }
    }
    if (Layer.EVENT in view.shown) {
        travel.forEach { add(AgendaBlock("v${it.start}", BlockKind.TRAVEL, "Trajet", local(it.start), local(it.end), travel = it)) }
    }
    if (Layer.SLOT in view.shown) {
        slots?.slots.orEmpty().forEach { slot: Slot ->
            add(AgendaBlock("s${slot.start}", BlockKind.SLOT, "Créneau libre", local(slot.start), local(slot.end)))
        }
    }
}

fun mondaysOf(days: List<LocalDate>): List<LocalDate> = days.map(::mondayOf).distinct()

fun Task.isSessionOn(days: List<LocalDate>, zone: ZoneId) =
    planId != null && scheduledStart != null && dayOf(scheduledStart, zone) in days
