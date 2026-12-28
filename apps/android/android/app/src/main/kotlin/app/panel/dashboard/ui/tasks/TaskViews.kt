package app.panel.dashboard.ui.tasks

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import app.panel.dashboard.data.model.Priority
import app.panel.dashboard.data.model.Task
import app.panel.dashboard.domain.ExamChange
import app.panel.dashboard.domain.HomeworkItem
import app.panel.dashboard.domain.NotebookItem
import app.panel.dashboard.domain.TaskItem
import app.panel.dashboard.domain.badge
import app.panel.dashboard.domain.fmtDateTime
import app.panel.dashboard.domain.fmtDuration
import app.panel.dashboard.domain.fmtTime
import app.panel.dashboard.domain.relativeDue
import app.panel.dashboard.domain.subjectTitle
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.PanelListItem
import app.panel.dashboard.ui.components.Place
import app.panel.dashboard.ui.components.Tag
import app.panel.dashboard.ui.components.plainText
import app.panel.dashboard.ui.components.plannerState
import app.panel.dashboard.ui.components.rememberQuickAction
import app.panel.dashboard.ui.navigation.HomeworkRoute
import app.panel.dashboard.ui.navigation.LocalNavigator
import java.time.ZoneId
import kotlinx.coroutines.launch

@Composable
fun PriorityTag(priority: Priority) {
    val colors = MaterialTheme.colorScheme
    when (priority) {
        Priority.URGENT -> Tag(priority.label, container = colors.error, content = colors.onError)
        Priority.HIGH -> Tag(priority.label, container = colors.errorContainer, content = colors.onErrorContainer)
        Priority.NORMAL -> Unit
        Priority.LOW -> Tag(priority.label, container = colors.surfaceContainerHighest, content = colors.onSurfaceVariant)
    }
}

/** Échéance, durée et créneau d'une tâche. */
@Composable
fun TaskFacts(task: Task, zone: ZoneId) = FlowRow(
    horizontalArrangement = Arrangement.spacedBy(8.dp),
    verticalArrangement = Arrangement.spacedBy(8.dp),
) {
    val colors = MaterialTheme.colorScheme
    PriorityTag(task.priority)
    if (task.planId == null) {
        relativeDue(task.dueAt, zone)?.let { due ->
            if (due.overdue && !task.isDone) {
                Tag(due.label, container = colors.errorContainer, content = colors.onErrorContainer)
            } else {
                Tag(due.label)
            }
        }
    }
    task.estimatedMinutes?.let { Tag(fmtDuration(it)) }
    task.scheduledStart?.let { start ->
        val end = task.scheduledEnd?.let { " – ${fmtTime(it, zone)}" }.orEmpty()
        Tag(fmtDateTime(start, zone) + end, container = colors.tertiaryContainer, content = colors.onTertiaryContainer)
    }
}

/** Ligne du cahier de textes : devoir ou tâche, avec sa case à cocher. */
@Composable
fun NotebookRow(item: NotebookItem, place: Place, modifier: Modifier = Modifier) = when (item) {
    is HomeworkItem -> HomeworkRow(item, place, modifier)
    is TaskItem -> TaskRow(item.task, place, modifier, item.change)
}

/** Case qui rebondit et vibre quand on la touche. */
@Composable
private fun DoneBox(done: Boolean, label: String, onChange: (Boolean) -> Unit) {
    val haptic = LocalHapticFeedback.current
    val scope = rememberCoroutineScope()
    val scale = remember { Animatable(1f) }
    val spring = MaterialTheme.motionScheme.fastSpatialSpec<Float>()
    Checkbox(
        done,
        {
            haptic.performHapticFeedback(if (it) HapticFeedbackType.ToggleOn else HapticFeedbackType.ToggleOff)
            scope.launch {
                scale.animateTo(1.35f, tween(90))
                scale.animateTo(1f, spring)
            }
            onChange(it)
        },
        Modifier.graphicsLayer {
            scaleX = scale.value
            scaleY = scale.value
        }.semantics { contentDescription = label },
    )
}

@Composable
private fun HomeworkRow(item: HomeworkItem, place: Place, modifier: Modifier) {
    val planner = LocalContainer.current.planner
    val navigator = LocalNavigator.current
    val run = rememberQuickAction()
    PanelListItem(
        subjectTitle(item.subject),
        modifier,
        place,
        text = when {
            !item.isHomework -> "Contenu de séance"
            item.content.isNotBlank() -> plainText(item.content)
            item.isDone -> "Fait"
            else -> null
        },
        leading = if (item.isHomework) {
            { DoneBox(item.isDone, "${subjectTitle(item.subject)} : fait") { done -> run { planner.setDone(item, done) } } }
        } else {
            null
        },
        trailing = if (item.isExam) {
            { Tag("Contrôle", container = MaterialTheme.colorScheme.tertiaryContainer, content = MaterialTheme.colorScheme.onTertiaryContainer) }
        } else {
            null
        },
        onClick = { navigator.open(HomeworkRoute(item.date.toString(), item.id)) },
    )
}

@Composable
fun TaskRow(task: Task, place: Place, modifier: Modifier = Modifier, change: ExamChange? = null) {
    val planner = LocalContainer.current.planner
    val actions = LocalTaskActions.current
    val zone = plannerState().zone
    val run = rememberQuickAction()
    val due = relativeDue(task.dueAt, zone)
    val overdue = due?.overdue == true && !task.isDone && task.planId == null
    PanelListItem(
        task.title,
        modifier,
        place,
        text = listOfNotNull(
            task.linkedSubject?.takeIf { task.planId == null }?.let { "Tâche liée" },
            task.scheduledStart?.let { start ->
                if (task.planId != null) {
                    "${fmtTime(start, zone)} – ${task.scheduledEnd?.let { fmtTime(it, zone) }.orEmpty()}"
                } else {
                    "planifiée ${fmtDateTime(start, zone)}"
                }
            },
            due?.label?.takeIf { task.planId == null },
            task.estimatedMinutes?.takeIf { task.planId == null }?.let(::fmtDuration),
        ).joinToString(" • "),
        textColor = if (overdue) MaterialTheme.colorScheme.error else Color.Unspecified,
        leading = { DoneBox(task.isDone, "${task.title} : faite") { done -> run { planner.setDone(task, done) } } },
        trailing = when {
            change != null -> {
                { Tag(change.badge, container = MaterialTheme.colorScheme.errorContainer, content = MaterialTheme.colorScheme.onErrorContainer) }
            }
            task.priority != Priority.NORMAL && !task.isDone -> {
                { PriorityTag(task.priority) }
            }
            else -> null
        },
        onClick = { actions.open(TaskAction.Details(task)) },
    )
}
