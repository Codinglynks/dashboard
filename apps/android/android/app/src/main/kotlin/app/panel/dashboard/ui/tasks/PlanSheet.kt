package app.panel.dashboard.ui.tasks

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import app.panel.dashboard.R
import app.panel.dashboard.data.model.CoursesIssue
import app.panel.dashboard.data.model.FreeSlots
import app.panel.dashboard.data.model.School
import app.panel.dashboard.data.model.Slot
import app.panel.dashboard.data.model.Suggestions
import app.panel.dashboard.data.model.Task
import app.panel.dashboard.data.repo.query
import app.panel.dashboard.domain.PanelClock
import app.panel.dashboard.domain.StartTime
import app.panel.dashboard.domain.capitalized
import app.panel.dashboard.domain.dayOf
import app.panel.dashboard.domain.durationMinutes
import app.panel.dashboard.domain.fmtDateTime
import app.panel.dashboard.domain.fmtDayLong
import app.panel.dashboard.domain.fmtDayShort
import app.panel.dashboard.domain.fmtDuration
import app.panel.dashboard.domain.fmtTime
import app.panel.dashboard.domain.instantOf
import app.panel.dashboard.domain.startBounds
import app.panel.dashboard.domain.startInSlot
import app.panel.dashboard.ui.components.FormError
import app.panel.dashboard.ui.components.ItemGroup
import app.panel.dashboard.ui.components.LoaderContent
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.LocalNotify
import app.panel.dashboard.ui.components.MessageBox
import app.panel.dashboard.ui.components.Notice
import app.panel.dashboard.ui.components.PanelListItem
import app.panel.dashboard.ui.components.PanelSheet
import app.panel.dashboard.ui.components.SectionTitle
import app.panel.dashboard.ui.components.Stepper
import app.panel.dashboard.ui.components.SubmitButton
import app.panel.dashboard.ui.components.TimeField
import app.panel.dashboard.ui.components.plannerState
import app.panel.dashboard.ui.components.rememberAction
import app.panel.dashboard.ui.components.rememberLoader
import java.time.LocalTime
import java.time.ZoneId
import java.time.temporal.ChronoUnit

fun coursesIssueText(issue: CoursesIssue, zone: ZoneId): String {
    val school = School.of(issue.school).label
    return when (issue.reason) {
        "reauth" -> "Vos cours ne sont pas pris en compte : votre session $school a expiré."
        "student" -> "Vos cours ne sont pas pris en compte : choisissez l’élève dans les paramètres."
        "partial" -> "Vos cours ne sont pas tous pris en compte : $school ne répond pas."
        "outdated" ->
            "Créneaux calculés avec l’emploi du temps du ${issue.fetchedAt?.let { fmtDayShort(it, zone) }} : $school ne répond pas."
        else -> "Vos cours ne sont pas pris en compte : $school ne répond pas."
    }
}

@Composable
fun CoursesNotice(issue: CoursesIssue?, zone: ZoneId) {
    if (issue != null) Notice(coursesIssueText(issue, zone))
}

/** Planifie une tâche dans un créneau libre des sept prochains jours ; l'événement va dans Google Agenda. */
@Composable
fun PlanSheet(task: Task, onClose: () -> Unit) {
    val container = LocalContainer.current
    val notify = LocalNotify.current
    val zone = plannerState().zone
    val action = rememberAction()
    var minutes by rememberSaveable { mutableIntStateOf(task.estimatedMinutes ?: 45) }
    var selected by remember { mutableStateOf<Slot?>(null) }
    var time by remember { mutableStateOf(LocalTime.MIN) }
    val slots = rememberLoader("free-slots", task.id) {
        val from = PanelClock.now().truncatedTo(ChronoUnit.SECONDS)
        container.api.get<FreeSlots>("/api/calendar/free-slots${query("from" to from, "to" to from.plus(7, ChronoUnit.DAYS))}")
    }
    val timing = selected?.let { startInSlot(it, zone, time, minutes, PanelClock.millis()) }

    fun pick(slot: Slot) {
        selected = slot
        // Début du créneau, ou maintenant s'il est déjà entamé.
        time = startBounds(slot, zone, minutes, PanelClock.millis())?.min ?: instantOf(slot.start).atZone(zone).toLocalTime()
    }

    PanelSheet(onClose, "Planifier", task.title) {
        Stepper("Durée", minutes, { minutes = it }, 5..480, step = 5, format = ::fmtDuration)
        LoaderContent(slots) { free ->
            CoursesNotice(free.coursesIssue, zone)
            val days = free.slots
                .filter { durationMinutes(it.start, it.end) >= minutes && instantOf(it.end) > PanelClock.now() }
                .groupBy { dayOf(it.start, zone) }
            if (days.isEmpty()) {
                MessageBox(R.drawable.ic_event_busy, "Aucun créneau libre assez long dans les 7 prochains jours.")
            }
            days.forEach { (day, list) ->
                SectionTitle(capitalized(fmtDayLong(day)))
                ItemGroup(list) { slot, place ->
                    PanelListItem(
                        "${fmtTime(slot.start, zone)} – ${fmtTime(slot.end, zone)}",
                        place = place,
                        text = "${fmtDuration(durationMinutes(slot.start, slot.end))} libres",
                        leading = { RadioButton(slot == selected, null) },
                        selected = slot == selected,
                        onClick = { pick(slot) },
                    )
                }
            }
        }
        if (selected != null) {
            TimeField("Heure de début", time, { time = it }, Modifier.fillMaxWidth())
            when (timing) {
                is StartTime.At -> Text(
                    "${fmtTime(timing.instant.toString(), zone)} – ${fmtTime(timing.end(minutes), zone)}",
                    style = MaterialTheme.typography.bodyLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                is StartTime.Refused -> FormError(timing.reason)
                null -> Unit
            }
        }
        FormError(action.error)
        SubmitButton(
            "Ajouter à l’agenda",
            {
                (timing as? StartTime.At)?.let { start ->
                    action.run {
                        container.planner.schedule(task.id, start.instant.toString(), start.end(minutes))
                        notify("Tâche ajoutée à l’agenda")
                        onClose()
                    }
                }
            },
            Modifier.fillMaxWidth(),
            action.busy,
            timing is StartTime.At,
        )
    }
}

private fun StartTime.At.end(minutes: Int) = instant.plusSeconds(minutes * 60L).toString()

private val REASONS = mapOf(
    "too_long" to "trop longue pour les créneaux disponibles",
    "no_slot" to "aucun créneau libre",
    "no_slot_before_due" to "aucun créneau avant l’échéance",
)

/** Créneaux proposés sur sept jours pour les tâches qui ont une durée estimée, à accepter une par une. */
@Composable
fun SuggestionsSheet(onClose: () -> Unit, onScheduled: () -> Unit) {
    val container = LocalContainer.current
    val state = plannerState()
    val zone = state.zone
    val action = rememberAction()
    val loader = rememberLoader("suggestions") { container.api.get<Suggestions>("/api/calendar/suggestions?days=7") }
    PanelSheet(
        onClose,
        "Planification",
        "Proposition de créneaux pour les tâches ouvertes qui ont une durée estimée, sur les 7 prochains jours.",
    ) {
        FormError(action.error)
        LoaderContent(loader) { result ->
            CoursesNotice(result.coursesIssue, zone)
            if (result.suggestions.isEmpty() && result.unplanned.isEmpty()) {
                MessageBox(R.drawable.ic_task_alt, "Rien à planifier", text = "Ajoutez une durée estimée à vos tâches.")
            }
            ItemGroup(result.suggestions) { suggestion, place ->
                PanelListItem(
                    suggestion.title,
                    place = place,
                    text = "${fmtDateTime(suggestion.start, zone)} – ${fmtTime(suggestion.end, zone)}",
                    trailing = {
                        TextButton(
                            {
                                action.run {
                                    container.planner.schedule(suggestion.taskId, suggestion.start, suggestion.end)
                                    loader.data = result.copy(suggestions = result.suggestions - suggestion)
                                    onScheduled()
                                }
                            },
                            enabled = !action.busy,
                        ) { Text("Accepter") }
                    },
                )
            }
            if (result.unplanned.isNotEmpty()) {
                SectionTitle("Non planifiées")
                ItemGroup(result.unplanned) { item, place ->
                    PanelListItem(
                        state.tasks?.find { it.id == item.taskId }?.title ?: "Tâche",
                        place = place,
                        text = capitalized(REASONS[item.reason] ?: item.reason),
                    )
                }
            }
        }
        Row(Modifier.fillMaxWidth(), Arrangement.End, Alignment.CenterVertically) { TextButton(onClose) { Text("Fermer") } }
    }
}
