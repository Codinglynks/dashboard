package app.panel.dashboard.ui.tasks

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import app.panel.dashboard.R
import app.panel.dashboard.data.api.ApiException
import app.panel.dashboard.data.api.userMessage
import app.panel.dashboard.data.model.RevisionPlan
import app.panel.dashboard.data.model.Task
import app.panel.dashboard.domain.Exam
import app.panel.dashboard.domain.ExamChange
import app.panel.dashboard.domain.HomeworkItem
import app.panel.dashboard.domain.dateOf
import app.panel.dashboard.domain.fmtDateTime
import app.panel.dashboard.domain.fmtDayLong
import app.panel.dashboard.domain.revisionOf
import app.panel.dashboard.domain.text
import app.panel.dashboard.ui.components.ConfirmDialog
import app.panel.dashboard.ui.components.FormError
import app.panel.dashboard.ui.components.LoadingBox
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.LocalIntegrations
import app.panel.dashboard.ui.components.LocalNotify
import app.panel.dashboard.ui.components.PanelSheet
import app.panel.dashboard.ui.components.SecondaryButton
import app.panel.dashboard.ui.components.SubmitButton
import app.panel.dashboard.ui.components.plannerState
import app.panel.dashboard.ui.components.rememberAction
import java.time.LocalDate

sealed interface TaskAction {
    data class Details(val task: Task) : TaskAction
    data class Create(val date: LocalDate? = null, val linkedTo: Exam? = null, val title: String = "", val text: String = "") : TaskAction
    data class Edit(val task: Task) : TaskAction
    data class Delete(val task: Task) : TaskAction
    data class Plan(val task: Task) : TaskAction
    data class PlanHomework(val homework: HomeworkItem) : TaskAction
    data class Revise(val exam: Exam, val alreadyPlanned: Boolean = false) : TaskAction
    data class DeletePlan(val plan: RevisionPlan) : TaskAction

    /** Ce que Google Agenda n'a pas reçu, après un échec. */
    data class CalendarGaps(val exam: Exam, val error: String?) : TaskAction
}

/** Fenêtre ouverte sur une tâche, la même depuis l'accueil, le cahier de textes ou l'agenda. */
class TaskActions {
    var current by mutableStateOf<TaskAction?>(null)
        private set

    fun open(action: TaskAction) {
        current = action
    }

    fun close() {
        current = null
    }
}

val LocalTaskActions = staticCompositionLocalOf { TaskActions() }

fun Task.exam(): Exam? = if (linkedRef == null || linkedDate == null) {
    null
} else {
    dateOf(linkedDate)?.let { Exam(linkedRef, it, linkedSubject.orEmpty()) }
}

private fun RevisionPlan.exam() = Exam(homeworkRef, dateOf(examDate) ?: LocalDate.MIN, subject)

@Composable
fun TaskActionHost(actions: TaskActions) {
    val planner = LocalContainer.current.planner
    val state = plannerState()
    val zone = state.zone
    val close = actions::close

    /** Après un changement de séances : ferme, ou dit ce que Google Agenda n'a pas reçu. */
    fun closeOrWarn(exam: Exam, error: String?) {
        if (error == null) close() else actions.open(TaskAction.CalendarGaps(exam, error))
    }

    when (val action = actions.current) {
        null -> Unit
        is TaskAction.Details -> {
            // La tâche affichée suit ses modifications ; supprimée ailleurs, la fenêtre se ferme.
            val task = state.tasks?.find { it.id == action.task.id }
            if (task == null) LaunchedEffect(Unit) { close() } else TaskSheet(task, actions)
        }
        is TaskAction.Create -> TaskEditorSheet(null, action, close)
        is TaskAction.Edit -> TaskEditorSheet(action.task, null, close)
        is TaskAction.Plan -> PlanSheet(action.task, close)
        is TaskAction.PlanHomework -> HomeworkPlan(action.homework, actions)
        is TaskAction.Delete -> {
            val task = action.task
            ConfirmDialog(
                if (task.planId != null) "Supprimer la séance" else "Supprimer la tâche",
                if (task.planId != null) {
                    "La séance du ${task.scheduledStart?.let { fmtDateTime(it, zone) }.orEmpty()} sera supprimée" +
                        (if (task.calendarState != null) ", ainsi que son événement Google Agenda" else "") +
                        ". Les autres séances du plan sont gardées."
                } else {
                    "« ${task.title} » sera supprimée définitivement. Un créneau déjà planifié reste dans votre agenda Google."
                },
                "Supprimer",
                {
                    val result = planner.deleteTask(task)
                    val exam = task.exam()
                    if (task.planId != null && exam != null) closeOrWarn(exam, result.calendarError) else close()
                },
                { if (actions.current == action) close() },
                icon = R.drawable.ic_delete,
            )
        }
        is TaskAction.Revise -> {
            val revision = revisionOf(action.exam.ref, state.followed.plans, state.tasks.orEmpty())
            val change = revision?.let { state.followed.changes[it.plan.id] }
            if (revision != null && change is ExamChange.Cancelled) {
                ExamCancelledDialog(revision.plan, change, actions)
            } else {
                val exam = (change as? ExamChange.Moved)?.exam ?: action.exam
                // Plan créé ailleurs entre-temps, ou contrôle déplacé : la fenêtre repart de ses séances.
                key(revision?.plan?.id, change?.key) {
                    RevisionSheet(
                        exam,
                        revision,
                        change as? ExamChange.Moved,
                        action.alreadyPlanned,
                        onClose = close,
                        onSaved = { result ->
                            if (revision != null || result.created) {
                                closeOrWarn(exam, result.calendarError)
                            } else {
                                actions.open(action.copy(alreadyPlanned = true))
                            }
                        },
                        onDelete = { actions.open(TaskAction.DeletePlan(it)) },
                    )
                }
            }
        }
        is TaskAction.DeletePlan -> ConfirmDialog(
            "Supprimer le plan",
            "Toutes les séances de révision du contrôle de ${action.plan.subject} seront supprimées, même celles déjà faites." +
                if (state.tasks.orEmpty().any { it.planId == action.plan.id && it.calendarState != null }) {
                    " Leurs événements Google Agenda aussi ; les autres ne changent pas."
                } else {
                    ""
                },
            "Supprimer",
            { closeOrWarn(action.plan.exam(), planner.deleteRevision(action.plan).calendarError) },
            { if (actions.current == action) close() },
            icon = R.drawable.ic_delete,
        )
        is TaskAction.CalendarGaps -> PanelSheet(close, "Google Agenda") {
            CalendarNotice(action.exam, action.error, onDone = close)
        }
    }
}

/** Un devoir se planifie par la tâche que Panel en dérive. */
@Composable
private fun HomeworkPlan(homework: HomeworkItem, actions: TaskActions) {
    val planner = LocalContainer.current.planner
    val notify = LocalNotify.current
    PanelSheet(actions::close, "Planifier", homework.subject) { LoadingBox() }
    LaunchedEffect(homework.key) {
        try {
            actions.open(TaskAction.Plan(planner.derivedTask(homework)))
        } catch (error: ApiException) {
            notify(error.userMessage())
            actions.close()
        }
    }
}

@Composable
private fun ExamCancelledDialog(plan: RevisionPlan, change: ExamChange, actions: TaskActions) {
    val planner = LocalContainer.current.planner
    val action = rememberAction()
    AlertDialog(
        onDismissRequest = actions::close,
        title = { Text("Adapter le plan") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("${change.text(dateOf(plan.examDate))} Vous pouvez garder les séances de révision ou supprimer tout le plan.")
                FormError(action.error)
            }
        },
        confirmButton = {
            TextButton(
                {
                    action.run {
                        planner.keepRevision(plan, change)
                        actions.close()
                    }
                },
                enabled = !action.busy,
            ) { Text("Garder") }
        },
        dismissButton = {
            TextButton({ actions.open(TaskAction.DeletePlan(plan)) }, enabled = !action.busy) { Text("Supprimer le plan") }
        },
    )
}

/** Fenêtre d'une tâche : ce qu'elle contient et ce qu'on peut en faire. */
@Composable
private fun TaskSheet(task: Task, actions: TaskActions) {
    val container = LocalContainer.current
    val linked = LocalIntegrations.current
    val zone = plannerState().zone
    val action = rememberAction()
    val isSession = task.planId != null
    val exam = task.exam()
    PanelSheet(actions::close, task.title, if (isSession) "Séance de révision" else taskOrigin(task)) {
        TaskFacts(task, zone)
        task.description?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodyLarge) }
        if (exam != null) {
            Text(
                "Liée au ${if (isSession) "contrôle" else "devoir"} de ${exam.subject} du ${fmtDayLong(exam.date)}.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        FormError(action.error)
        SubmitButton(
            if (task.isDone) "Marquer à faire" else "Marquer comme faite",
            {
                action.run {
                    container.planner.setDone(task, !task.isDone)
                    actions.close()
                }
            },
            Modifier.fillMaxWidth(),
            action.busy,
        )
        Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp)) {
            if (isSession && exam != null) {
                SecondaryButton("Voir le plan", { actions.open(TaskAction.Revise(exam)) }, Modifier.weight(1f), R.drawable.ic_psychology)
            } else {
                SecondaryButton("Modifier", { actions.open(TaskAction.Edit(task)) }, Modifier.weight(1f), R.drawable.ic_edit)
            }
            SecondaryButton("Supprimer", { actions.open(TaskAction.Delete(task)) }, Modifier.weight(1f), R.drawable.ic_delete)
        }
        if (!isSession && !task.isDone && linked.google.canPlan) {
            if (task.scheduledStart == null) {
                SecondaryButton("Planifier", { actions.open(TaskAction.Plan(task)) }, Modifier.fillMaxWidth(), R.drawable.ic_event_available)
            } else {
                SecondaryButton(
                    "Retirer de l’agenda",
                    { action.run { container.planner.unschedule(task.id) } },
                    Modifier.fillMaxWidth(),
                    R.drawable.ic_event_busy,
                )
            }
        }
    }
}

private fun taskOrigin(task: Task) = when (task.source) {
    "gmail" -> "Tâche créée depuis un mail"
    "ecoledirecte" -> "Devoir"
    else -> "Tâche"
}
