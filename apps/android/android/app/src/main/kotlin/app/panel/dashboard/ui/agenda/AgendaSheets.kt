package app.panel.dashboard.ui.agenda

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import app.panel.dashboard.R
import app.panel.dashboard.data.model.CalendarEvent
import app.panel.dashboard.data.model.Ok
import app.panel.dashboard.data.model.RemovedEvents
import app.panel.dashboard.data.repo.encode
import app.panel.dashboard.domain.Exam
import app.panel.dashboard.domain.ExamChange
import app.panel.dashboard.domain.HomeworkItem
import app.panel.dashboard.domain.capitalized
import app.panel.dashboard.domain.dateOf
import app.panel.dashboard.domain.durationMinutes
import app.panel.dashboard.domain.fmtDateTime
import app.panel.dashboard.domain.fmtDayLong
import app.panel.dashboard.domain.fmtTime
import app.panel.dashboard.domain.isoOf
import app.panel.dashboard.domain.sameCourse
import app.panel.dashboard.domain.subjectTitle
import app.panel.dashboard.domain.text
import app.panel.dashboard.ui.components.DateField
import app.panel.dashboard.ui.components.FormError
import app.panel.dashboard.ui.components.ItemGroup
import app.panel.dashboard.ui.components.LoadingBox
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.LocalIntegrations
import app.panel.dashboard.ui.components.PanelIcon
import app.panel.dashboard.ui.components.PanelListItem
import app.panel.dashboard.ui.components.PanelSheet
import app.panel.dashboard.ui.components.SecondaryButton
import app.panel.dashboard.ui.components.SectionTitle
import app.panel.dashboard.ui.components.SubmitButton
import app.panel.dashboard.ui.components.Tag
import app.panel.dashboard.ui.components.TimeField
import app.panel.dashboard.ui.components.openWeb
import app.panel.dashboard.ui.components.plannerState
import app.panel.dashboard.ui.components.rememberAction
import app.panel.dashboard.ui.components.rememberLoader
import app.panel.dashboard.ui.components.rememberQuickAction
import app.panel.dashboard.ui.notebook.SessionRow
import app.panel.dashboard.ui.tasks.LocalTaskActions
import app.panel.dashboard.ui.tasks.NotebookRow
import app.panel.dashboard.ui.tasks.TaskAction
import app.panel.dashboard.domain.TaskItem
import java.time.LocalDate
import java.time.ZoneId
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray

@Composable
private fun Fact(icon: Int, label: String, value: String) = Row(
    Modifier.fillMaxWidth(),
    Arrangement.spacedBy(16.dp),
    Alignment.CenterVertically,
) {
    PanelIcon(icon, tint = MaterialTheme.colorScheme.onSurfaceVariant)
    Column {
        Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, style = MaterialTheme.typography.bodyLarge)
    }
}

/** Détail d'un bloc de la grille, et ce qu'on peut en faire. */
@Composable
fun BlockSheet(block: AgendaBlock, onClose: () -> Unit, onChanged: () -> Unit) {
    val zone = plannerState().zone
    val day = capitalized(fmtDayLong(block.start.toLocalDate()))
    val hours = "$day, ${fmtTime(block.start.toLocalTime())} – ${fmtTime(block.end.toLocalTime())}"
    PanelSheet(onClose, if (block.course != null) subjectTitle(block.title) else block.title, hours) {
        if (block.course != null) CourseDetails(block, onClose) else BlockDetails(block, zone, onClose, onChanged)
    }
}

@Composable
private fun CourseDetails(block: AgendaBlock, onClose: () -> Unit) {
    val container = LocalContainer.current
    val course = block.course ?: return
    val date = block.start.toLocalDate()
    val state = plannerState()
    val reading = rememberLoader("homework", date, true) { container.planner.loadDay(date) }
    val colors = MaterialTheme.colorScheme
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (course.isAnnule) Tag("Cours annulé", container = colors.error, content = colors.onError)
        if (course.isModifie) Tag("Cours modifié", container = colors.tertiaryContainer, content = colors.onTertiaryContainer)
        if (course.typeCours.isNotBlank() && course.typeCours != "COURS") Tag(subjectTitle(course.typeCours))
    }
    if (course.prof.isNotBlank()) Fact(R.drawable.ic_person, "Professeur", course.prof)
    if (course.salle.isNotBlank()) Fact(R.drawable.ic_location_on, "Salle", course.salle)
    listOf(course.classe, course.groupe).filter { it.isNotBlank() }.takeIf { it.isNotEmpty() }?.let {
        Fact(R.drawable.ic_group, if (course.groupe.isBlank()) "Classe" else "Groupe", it.joinToString(", "))
    }
    val items: List<HomeworkItem> = state.homework[date].orEmpty()
        .filter { sameCourse(it.subjectCode, it.subject, course.codeMatiere, course.matiere) }
    if (items.isEmpty()) {
        if (reading.loading) LoadingBox()
        return
    }
    val homework = items.filter { it.isHomework }
    val sessions = items.filter { it.sessionContent.isNotBlank() || it.sessionFiles.isNotEmpty() }
    // Une ligne ouvre sa propre page : la feuille se referme derrière elle.
    val actions = LocalTaskActions.current
    if (homework.isNotEmpty()) {
        SectionTitle("À faire pour ce cours")
        ItemGroup(homework) { item, place -> NotebookRow(item, place) }
    }
    if (sessions.isNotEmpty()) {
        SectionTitle("Contenu de séance")
        ItemGroup(sessions) { item, place -> SessionRow(item, place) }
    }
    LaunchedEffect(actions.current) { if (actions.current != null) onClose() }
}

@Composable
private fun BlockDetails(block: AgendaBlock, zone: ZoneId, onClose: () -> Unit, onChanged: () -> Unit) {
    val container = LocalContainer.current
    val google = LocalIntegrations.current.google
    val context = LocalContext.current
    val actions = LocalTaskActions.current
    val state = plannerState()
    val run = rememberQuickAction()
    val task = block.task
    val session = task?.takeIf { it.planId != null }
    val plan = session?.let { state.followed.plans.find { plan -> plan.id == it.planId } }
    val change = plan?.let { state.followed.changes[it.id] }
    val exam = plan?.let { Exam(it.homeworkRef, dateOf(it.examDate) ?: LocalDate.MIN, it.subject) }

    Tag(if (session != null) "Révision" else block.kind.label)
    if (plan != null && exam != null) {
        val note = change?.let { ". ${it.text()}" }.orEmpty()
        Fact(R.drawable.ic_assignment, "Contrôle", "${subjectTitle(plan.subject)}, ${fmtDayLong(exam.date)}$note")
    }
    if (session?.calendarState == "pending") {
        Fact(R.drawable.ic_sync, "Google Agenda", if (session.calendarEventId != null) "Pas encore à jour" else "Pas encore ajoutée")
    }
    block.event?.location?.let { Fact(R.drawable.ic_location_on, "Lieu", it) }
    block.travel?.from?.let { Fact(R.drawable.ic_directions_walk, "Départ", it) }
    block.travel?.to?.let { Fact(R.drawable.ic_flag, "Arrivée", it) }
    task?.description?.let { Fact(R.drawable.ic_description, if (session != null) "Objectif" else "Description", it) }

    val eventId = block.event?.id ?: task?.calendarEventId
    if (session != null || (google.canPlan && block.kind != BlockKind.SLOT && eventId != null)) {
        MoveForm(block, zone) { start, end ->
            if (session != null) {
                val moved = container.planner.moveSession(session.id, start, durationMinutes(start, end))
                onClose()
                if (exam != null && moved.calendarState == "pending") actions.open(TaskAction.CalendarGaps(exam, null))
            } else {
                container.api.patch<Ok>(
                    "/api/calendar/events/${encode(eventId!!)}",
                    buildJsonObject {
                        put("start", start)
                        put("end", end)
                    },
                )
                onClose()
                container.planner.loadTasks()
            }
            onChanged()
        }
    }

    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        block.event?.htmlLink?.let { link ->
            SecondaryButton("Ouvrir dans Google Agenda", { context.openWeb(link) }, icon = R.drawable.ic_open_in_new)
        }
        if (exam != null) {
            SecondaryButton(
                if (change is ExamChange.Moved) "Adapter le plan" else "Modifier le plan",
                {
                    onClose()
                    actions.open(TaskAction.Revise(exam))
                },
                icon = R.drawable.ic_edit,
            )
        }
        if (session != null) {
            SecondaryButton(
                "Supprimer",
                {
                    onClose()
                    actions.open(TaskAction.Delete(session))
                },
                icon = R.drawable.ic_delete,
            )
        }
        val planned = task?.id ?: block.event?.taskId
        if (session == null && block.kind == BlockKind.TASK && planned != null) {
            if (task != null) {
                SecondaryButton(
                    "Voir la tâche",
                    {
                        onClose()
                        actions.open(TaskAction.Details(task))
                    },
                    icon = R.drawable.ic_task_alt,
                )
            }
            SecondaryButton(
                "Retirer de l’agenda",
                {
                    onClose()
                    run {
                        container.planner.unschedule(planned)
                        onChanged()
                    }
                },
                icon = R.drawable.ic_event_busy,
            )
        }
    }
}

/** Déplacement d'un événement Google Agenda ou d'une séance de révision. */
@Composable
private fun MoveForm(block: AgendaBlock, zone: ZoneId, onMove: suspend (start: String, end: String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    var date by remember { mutableStateOf(block.start.toLocalDate()) }
    var from by remember { mutableStateOf(block.start.toLocalTime()) }
    var to by remember { mutableStateOf(block.end.toLocalTime()) }
    val action = rememberAction()
    if (!open) {
        SecondaryButton("Déplacer", { open = true }, icon = R.drawable.ic_schedule)
        return
    }
    SectionTitle("Déplacer")
    DateField("Jour", date, { if (it != null) date = it })
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        TimeField("Début", from, { from = it }, Modifier.weight(1f))
        TimeField("Fin", to, { to = it }, Modifier.weight(1f))
    }
    FormError(action.error ?: "La fin doit suivre le début.".takeIf { to <= from })
    SubmitButton(
        "Enregistrer le nouveau créneau",
        { action.run { onMove(isoOf(date, from, zone), isoOf(date, to, zone)) } },
        Modifier.fillMaxWidth(),
        busy = action.busy,
        enabled = to > from,
    )
}

/** Cours annulés encore dans Google Agenda, à supprimer un par un ou tous à la fois. */
@Composable
fun CancelledCoursesSheet(
    model: AgendaModel,
    mondays: List<LocalDate>,
    zone: ZoneId,
    onClose: () -> Unit,
    onChanged: () -> Unit,
) {
    val container = LocalContainer.current
    val action = rememberAction()
    val events = mondays.flatMap { model.week(it)?.cancelled.orEmpty() }.distinctBy { it.id }
    LaunchedEffect(events.isEmpty()) { if (events.isEmpty()) onClose() }

    fun remove(chosen: List<CalendarEvent>) = action.run {
        val result = container.api.post<RemovedEvents>(
            "/api/calendar/cancelled-courses/remove",
            buildJsonObject {
                put("from", rangeStart(mondays.first(), zone))
                put("to", rangeStart(mondays.last().plusDays(7), zone))
                putJsonArray("eventIds") { chosen.take(20).forEach { add(it.id) } }
            },
        )
        mondays.mapNotNull(model::week).forEach { week -> week.cancelled = week.cancelled.filter { it.id !in result.removed } }
        onChanged()
    }
    PanelSheet(
        onClose,
        "Cours annulés",
        "Ces cours sont annulés mais figurent encore dans Google Agenda. Un événement supprimé reste 30 jours dans la corbeille de Google.",
    ) {
        FormError(action.error)
        ItemGroup(events) { event, place ->
            PanelListItem(
                event.title,
                place = place,
                text = "${fmtDateTime(event.start, zone)} – ${fmtTime(event.end, zone)}",
                trailing = { TextButton({ remove(listOf(event)) }, enabled = !action.busy) { Text("Supprimer") } },
            )
        }
        if (events.size > 1) {
            SubmitButton("Tout supprimer", { remove(events) }, Modifier.fillMaxWidth(), busy = action.busy, destructive = true)
        }
    }
}
