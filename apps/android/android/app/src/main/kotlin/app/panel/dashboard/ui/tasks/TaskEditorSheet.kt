package app.panel.dashboard.ui.tasks

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import app.panel.dashboard.data.model.Priority
import app.panel.dashboard.data.model.Task
import app.panel.dashboard.data.repo.TaskDraft
import app.panel.dashboard.domain.dateOf
import app.panel.dashboard.domain.dayOf
import app.panel.dashboard.domain.dueOn
import app.panel.dashboard.domain.fmtDayLong
import app.panel.dashboard.ui.components.DateField
import app.panel.dashboard.ui.components.DropdownField
import app.panel.dashboard.ui.components.FormError
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.PanelField
import app.panel.dashboard.ui.components.PanelSheet
import app.panel.dashboard.ui.components.SubmitButton
import app.panel.dashboard.ui.components.plannerState
import app.panel.dashboard.ui.components.rememberAction

private val PRIORITIES = listOf(Priority.LOW, Priority.NORMAL, Priority.HIGH, Priority.URGENT).map { it to it.label }

/** Création (avec [create]) ou modification d'une tâche. */
@Composable
fun TaskEditorSheet(task: Task?, create: TaskAction.Create?, onClose: () -> Unit) {
    val planner = LocalContainer.current.planner
    val zone = plannerState().zone
    val action = rememberAction()
    var title by rememberSaveable { mutableStateOf(task?.title ?: create?.title.orEmpty()) }
    var description by rememberSaveable { mutableStateOf(task?.description ?: create?.text.orEmpty()) }
    var minutes by rememberSaveable { mutableStateOf(task?.estimatedMinutes?.toString().orEmpty()) }
    var priority by rememberSaveable { mutableStateOf(task?.priority ?: Priority.NORMAL) }
    var due by rememberSaveable {
        mutableStateOf(if (task != null) task.dueAt?.let { dayOf(it, zone) } else create?.linkedTo?.date ?: create?.date)
    }
    val linked = create?.linkedTo ?: task?.exam()
    val length = minutes.toIntOrNull()
    val lengthError = "Entre 5 et 1440 minutes.".takeIf { minutes.isNotEmpty() && (length == null || length !in 5..1440) }
    val save = {
        action.run {
            val draft = TaskDraft(
                title = title,
                description = description,
                estimatedMinutes = length,
                priority = priority,
                // Échéance inchangée : son heure exacte est gardée.
                dueAt = if (task?.dueAt != null && due == dayOf(task.dueAt, zone)) task.dueAt else due?.let { dueOn(it, zone) },
                linkedTo = create?.linkedTo,
            )
            if (task == null) planner.createTask(draft) else planner.updateTask(task.id, draft)
            onClose()
        }
    }
    PanelSheet(onClose, if (task == null) "Nouvelle tâche" else "Modifier la tâche") {
        PanelField("Titre", title, { title = it.take(200) }, hint = "Ex. : réviser le chapitre 4".takeIf { title.isEmpty() })
        PanelField("Description", description, { description = it.take(5000) }, singleLine = false, minLines = 2)
        Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(12.dp)) {
            PanelField(
                "Durée",
                minutes,
                { text -> minutes = text.filter(Char::isDigit).take(4) },
                Modifier.weight(1f),
                keyboard = KeyboardType.Number,
                error = lengthError,
                suffix = "min",
            )
            DropdownField("Priorité", PRIORITIES, priority, { priority = it }, Modifier.weight(1f))
        }
        DateField("Échéance", due, { due = it }, Modifier.fillMaxWidth(), canClear = true)
        if (linked != null) {
            Text(
                "Liée au devoir de ${linked.subject} du ${fmtDayLong(linked.date)} : elle s’affiche avec lui dans le cahier de texte.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        FormError(action.error)
        SubmitButton(
            if (task == null) "Créer" else "Enregistrer",
            save,
            Modifier.fillMaxWidth(),
            action.busy,
            title.isNotBlank() && lengthError == null,
        )
    }
}
