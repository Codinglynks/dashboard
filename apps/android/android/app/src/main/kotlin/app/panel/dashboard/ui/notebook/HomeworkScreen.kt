package app.panel.dashboard.ui.notebook

import androidx.compose.animation.Crossfade
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.ToggleButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import app.panel.dashboard.R
import app.panel.dashboard.data.model.SchoolDocument
import app.panel.dashboard.domain.Exam
import app.panel.dashboard.domain.HomeworkItem
import app.panel.dashboard.domain.TaskItem
import app.panel.dashboard.domain.fmtDayLong
import app.panel.dashboard.domain.relativeDay
import app.panel.dashboard.domain.revisionOf
import app.panel.dashboard.domain.subjectTitle
import app.panel.dashboard.ui.components.Appear
import app.panel.dashboard.ui.components.FileItem
import app.panel.dashboard.ui.components.ItemGroup
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.LocalIntegrations
import app.panel.dashboard.ui.components.MessageBox
import app.panel.dashboard.ui.components.Page
import app.panel.dashboard.ui.components.PageColumn
import app.panel.dashboard.ui.components.PanelIcon
import app.panel.dashboard.ui.components.PanelListItem
import app.panel.dashboard.ui.components.Place
import app.panel.dashboard.ui.components.RollingText
import app.panel.dashboard.ui.components.SchoolErrorBox
import app.panel.dashboard.ui.components.SchoolText
import app.panel.dashboard.ui.components.SecondaryButton
import app.panel.dashboard.ui.components.SectionTitle
import app.panel.dashboard.ui.components.ShapedIcon
import app.panel.dashboard.ui.components.SkeletonMessage
import app.panel.dashboard.ui.components.SkeletonText
import app.panel.dashboard.ui.components.Tag
import app.panel.dashboard.ui.components.plainText
import app.panel.dashboard.ui.components.plannerState
import app.panel.dashboard.ui.components.rememberLoader
import app.panel.dashboard.ui.components.rememberQuickAction
import app.panel.dashboard.ui.navigation.HomeworkRoute
import app.panel.dashboard.ui.navigation.LocalNavigator
import app.panel.dashboard.ui.tasks.LocalTaskActions
import app.panel.dashboard.ui.tasks.NotebookRow
import app.panel.dashboard.ui.tasks.TaskAction
import app.panel.dashboard.ui.theme.card
import app.panel.dashboard.ui.theme.subjectColors
import java.time.LocalDate

/** Contenu d'une séance, dans la page du jour. */
@Composable
fun SessionRow(item: HomeworkItem, place: Place) {
    val navigator = LocalNavigator.current
    val colors = subjectColors(item.subject)
    PanelListItem(
        subjectTitle(item.subject),
        place = place,
        text = plainText(item.sessionContent).ifBlank { "${item.sessionFiles.size} document(s)" },
        leading = { ShapedIcon(R.drawable.ic_description, container = colors.container, content = colors.content) },
        onClick = { navigator.open(HomeworkRoute(item.date.toString(), item.id)) },
    )
}

/** Un devoir : énoncé, pièces jointes, contenu de la séance, tâches liées et planification. */
@Composable
fun HomeworkScreen(route: HomeworkRoute) {
    val container = LocalContainer.current
    val linked = LocalIntegrations.current
    val navigator = LocalNavigator.current
    val planner = plannerState()
    val date = LocalDate.parse(route.date)
    val item = planner.homework[date]?.find { it.id == route.id }
    val reading = rememberLoader("homework", date, linked.schoolReady) { container.planner.loadDay(date) }
    Page(
        item?.let { subjectTitle(it.subject) } ?: "Devoir",
        subtitle = item?.teacher?.ifBlank { null },
        onBack = navigator::back,
        busy = reading.updating,
    ) { padding ->
        PageColumn(padding, spacing = 12.dp) {
            val error = reading.error
            when {
                item != null -> HomeworkContent(item)
                reading.loading -> SkeletonMessage()
                error != null -> SchoolErrorBox(error, reading::reload)
                else -> MessageBox(R.drawable.ic_help, "Ce devoir n’est plus dans votre cahier de texte.")
            }
            if (item != null && !item.isDetailed) {
                if (error != null) SchoolErrorBox(error, reading::reload) else SkeletonText()
            }
        }
    }
}

@Composable
private fun HomeworkContent(item: HomeworkItem) {
    val container = LocalContainer.current
    val google = LocalIntegrations.current.google
    val actions = LocalTaskActions.current
    val planner = plannerState()
    val run = rememberQuickAction()
    val colors = MaterialTheme.colorScheme
    val exam = item.ref?.let { Exam(it, item.date, item.subject) }

    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Tag(
            (if (item.isHomework) "Pour : " else "") + relativeDay(item.date, planner.zone),
            container = colors.primaryContainer,
            content = colors.onPrimaryContainer,
        )
        if (item.isExam) Tag("Contrôle", container = colors.tertiaryContainer, content = colors.onTertiaryContainer)
        item.givenOn?.let { Tag("Donné le ${fmtDayLong(it)}") }
    }

    if (item.isHomework) {
        ToggleButton(
            item.isDone,
            { done -> run { container.planner.setDone(item, done) } },
            Modifier.fillMaxWidth().heightIn(min = 56.dp),
        ) {
            Crossfade(item.isDone, Modifier.padding(end = 8.dp), label = "fait") {
                PanelIcon(if (it) R.drawable.ic_check_circle_filled else R.drawable.ic_radio_button_unchecked)
            }
            RollingText(if (item.isDone) "Devoir fait" else "Marquer comme fait", style = MaterialTheme.typography.titleMedium)
        }
    }
    if (item.content.isNotBlank()) Appear { TextCard(item.content) }
    Attachments(item.files, item.id)

    if (item.isHomework && item.ref != null) {
        val tasks = planner.tasks.orEmpty().filter { it.linkedRef == item.ref }
        if (tasks.isNotEmpty()) {
            SectionTitle(if (item.isExam) "Tâches et révisions" else "Tâches liées")
            ItemGroup(tasks) { task, place -> NotebookRow(TaskItem(task, planner.followed.changes[task.planId]), place) }
        }
        val isFuture = item.date > planner.today
        if (item.isExam && (isFuture || revisionOf(item.ref, planner.followed.plans, planner.tasks.orEmpty()) != null)) {
            SecondaryButton(
                "Réviser",
                { actions.open(TaskAction.Revise(exam!!)) },
                Modifier.fillMaxWidth(),
                R.drawable.ic_psychology,
            )
        }
        SecondaryButton(
            "Ajouter une tâche liée",
            { actions.open(TaskAction.Create(linkedTo = exam)) },
            Modifier.fillMaxWidth(),
            R.drawable.ic_add,
        )
        if (google.canPlan && !item.isDone && item.date >= planner.today) {
            SecondaryButton(
                "Planifier dans l’agenda",
                { actions.open(TaskAction.PlanHomework(item)) },
                Modifier.fillMaxWidth(),
                R.drawable.ic_event_available,
            )
        }
    }

    if (item.sessionContent.isNotBlank() || item.sessionFiles.isNotEmpty()) {
        SectionTitle("Contenu de la séance")
        if (item.sessionContent.isNotBlank()) TextCard(item.sessionContent)
        Attachments(item.sessionFiles, item.id)
    }
}

@Composable
private fun TextCard(content: String) =
    Surface(Modifier.fillMaxWidth(), RoundedCornerShape(20.dp), MaterialTheme.colorScheme.card) {
        SchoolText(content, Modifier.padding(16.dp))
    }

@Composable
private fun Attachments(files: List<SchoolDocument>, homework: Long) {
    if (files.isEmpty()) return
    Column { ItemGroup(files) { file, place -> FileItem(file, place, homework) } }
}
