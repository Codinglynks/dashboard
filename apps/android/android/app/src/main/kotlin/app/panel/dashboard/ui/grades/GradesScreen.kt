package app.panel.dashboard.ui.grades

import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.staggeredgrid.LazyStaggeredGridScope
import androidx.compose.foundation.lazy.staggeredgrid.LazyVerticalStaggeredGrid
import androidx.compose.foundation.lazy.staggeredgrid.StaggeredGridCells
import androidx.compose.foundation.lazy.staggeredgrid.StaggeredGridItemSpan
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.FilterChip
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.panel.dashboard.R
import app.panel.dashboard.data.api.userMessage
import app.panel.dashboard.data.model.GradeGoal
import app.panel.dashboard.domain.Badge
import app.panel.dashboard.domain.GoalResult
import app.panel.dashboard.domain.Grade
import app.panel.dashboard.domain.GradeBook
import app.panel.dashboard.domain.Period
import app.panel.dashboard.domain.SimulatedGrade
import app.panel.dashboard.domain.Subject
import app.panel.dashboard.domain.excludedKey
import app.panel.dashboard.domain.fmtAverage
import app.panel.dashboard.domain.fmtDayShort
import app.panel.dashboard.domain.fmtGrade
import app.panel.dashboard.domain.goalPeriod
import app.panel.dashboard.domain.goalSubject
import app.panel.dashboard.domain.planGoal
import app.panel.dashboard.domain.streakPhrase
import app.panel.dashboard.domain.subjectTitle
import app.panel.dashboard.ui.components.Appear
import app.panel.dashboard.ui.components.ChoiceGroup
import app.panel.dashboard.ui.components.ItemGroup
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.LocalGrades
import app.panel.dashboard.ui.components.LocalIntegrations
import app.panel.dashboard.ui.components.LocalUser
import app.panel.dashboard.ui.components.MessageBox
import app.panel.dashboard.ui.components.Notice
import app.panel.dashboard.ui.components.Page
import app.panel.dashboard.ui.components.PagePadding
import app.panel.dashboard.ui.components.PanelIcon
import app.panel.dashboard.ui.components.PanelListItem
import app.panel.dashboard.ui.components.Place
import app.panel.dashboard.ui.components.RollingText
import app.panel.dashboard.ui.components.SchoolErrorBox
import app.panel.dashboard.ui.components.SchoolNotLinked
import app.panel.dashboard.ui.components.SchoolReauthNotice
import app.panel.dashboard.ui.components.SectionTitle
import app.panel.dashboard.ui.components.SkeletonGrades
import app.panel.dashboard.ui.components.Tag
import app.panel.dashboard.ui.components.plannerState
import app.panel.dashboard.ui.components.rememberLoader
import app.panel.dashboard.ui.theme.card
import app.panel.dashboard.ui.theme.subjectColors
import kotlin.math.abs

private enum class View(val label: String) { SUBJECTS("Matières"), GRADES("Notes"), CHARTS("Graphiques") }

@Composable
fun GradesScreen() {
    val loader = LocalGrades.current
    if (loader == null) {
        Page("Notes") { padding -> SchoolNotLinked("vos notes", Modifier.padding(padding)) }
        return
    }
    val container = LocalContainer.current
    val linked = LocalIntegrations.current
    val student = linked.school.selectedStudentId
    var simulated by remember { mutableStateOf(emptyList<SimulatedGrade>()) }
    var periodKey by rememberSaveable { mutableStateOf<String?>(null) }
    var view by rememberSaveable { mutableStateOf(View.SUBJECTS) }
    val goals = rememberLoader("goals") { student?.let { container.school.goals(it) }.orEmpty() }
    val data = loader.data
    val book = data?.let { rememberGradeBook(it, simulated) }
    val period = book?.period(periodKey)

    Page(
        "Notes",
        subtitle = period?.name,
        actions = {
            if (simulated.isNotEmpty()) {
                IconButton({ simulated = emptyList() }) { PanelIcon(R.drawable.ic_undo, "Retirer les notes simulées") }
            }
        },
        refreshing = loader.refreshing,
        busy = loader.updating || goals.updating,
        onRefresh = {
            loader.refresh()
            goals.reload()
        },
        header = {
            if (book != null && book.periods.size > 1) {
                Row(
                    Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = PagePadding),
                    Arrangement.spacedBy(8.dp),
                ) {
                    book.periods.forEach {
                        FilterChip(it.key == period?.key, { periodKey = it.key }, { Text(it.name) }, Modifier.heightIn(min = 48.dp))
                    }
                }
            }
        },
    ) { padding ->
        val error = loader.error
        when {
            book != null && period != null -> LazyVerticalStaggeredGrid(
                StaggeredGridCells.Adaptive(340.dp),
                Modifier.fillMaxSize(),
                contentPadding = PaddingValues(
                    start = PagePadding,
                    end = PagePadding,
                    top = padding.calculateTopPadding() + 8.dp,
                    bottom = padding.calculateBottomPadding() + 24.dp,
                ),
                verticalItemSpacing = 12.dp,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                item("top", span = StaggeredGridItemSpan.FullLine) {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        SchoolReauthNotice()
                        data.staleBecause?.takeIf { !it.isSchoolReauth }?.let {
                            Notice("Dernières notes synchronisées : ${it.userMessage()}")
                        }
                        Appear { Summary(period) }
                        ChoiceGroup(View.entries.map { it to it.label }, view, { view = it })
                    }
                }
                when (view) {
                    View.SUBJECTS -> subjects(book, period, goals.data, { simulated = simulated + it }, { id ->
                        simulated = simulated.filter { it.id != id }
                    }) { goals.data = it }
                    View.GRADES -> item("grades", span = StaggeredGridItemSpan.FullLine) { Box(Modifier.animateItem()) { AllGrades(period) } }
                    View.CHARTS -> {
                        item("history") { Box(Modifier.animateItem()) { AverageHistoryChart(period.history) } }
                        item("averages") { Box(Modifier.animateItem()) { SubjectAveragesChart(period) } }
                        item("strengths") { Box(Modifier.animateItem()) { Strengths(period) } }
                        item("badges") { Box(Modifier.animateItem()) { Badges(book.badges) } }
                    }
                }
            }
            book != null -> MessageBox(R.drawable.ic_leaderboard, "Aucune note pour le moment", Modifier.padding(padding))
            error != null -> SchoolErrorBox(error, loader::reload, Modifier.padding(padding).padding(PagePadding))
            else -> SkeletonGrades(Modifier.padding(padding).padding(horizontal = PagePadding, vertical = 8.dp))
        }
    }
}

@Composable
private fun Summary(period: Period) = Surface(
    Modifier.fillMaxWidth(),
    RoundedCornerShape(32.dp),
    MaterialTheme.colorScheme.primaryContainer,
    MaterialTheme.colorScheme.onPrimaryContainer,
) {
    Column(Modifier.padding(20.dp), Arrangement.spacedBy(8.dp)) {
        Text("Moyenne générale", style = MaterialTheme.typography.titleSmallEmphasized)
        Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(16.dp), Alignment.Bottom) {
            RollingText(fmtAverage(period.generalAverage), Modifier.weight(1f), MaterialTheme.typography.displayLargeEmphasized)
            period.classGeneralAverage?.let {
                Column(Modifier.padding(bottom = 8.dp), horizontalAlignment = Alignment.End) {
                    Text(fmtGrade(it), style = MaterialTheme.typography.headlineSmallEmphasized)
                    Text("Classe", style = MaterialTheme.typography.labelMedium)
                }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            PanelIcon(
                if (period.streak > 0) R.drawable.ic_local_fire_department_filled else R.drawable.ic_local_fire_department,
                "Série",
            )
            Column {
                Text(
                    "Série : ${period.streak} (record : ${period.maxStreak})",
                    style = MaterialTheme.typography.labelLargeEmphasized,
                )
                Text(streakPhrase(period, plannerState().today), style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}

private class GoalKey(val period: String, val subject: String) {
    fun of(goals: List<GradeGoal>?) = goals?.find { it.period == period && it.subject == subject }
}

private fun goalKey(period: Period, subject: Subject): GoalKey? =
    period.start?.let { GoalKey(goalPeriod(it, period.key), goalSubject(period.subjects, subject.key)) }

private fun LazyStaggeredGridScope.subjects(
    book: GradeBook,
    period: Period,
    goals: List<GradeGoal>?,
    onSimulate: (SimulatedGrade) -> Unit,
    onForget: (String) -> Unit,
    onGoals: (List<GradeGoal>) -> Unit,
) {
    period.subjects.values.forEachIndexed { index, subject ->
        if (subject.isCategory) {
            item("c${subject.key}", span = StaggeredGridItemSpan.FullLine) {
                SectionTitle(
                    subjectTitle(subject.name) + subject.average?.let { " : ${fmtGrade(it)}" }.orEmpty(),
                    Modifier.animateItem().padding(top = 4.dp),
                )
            }
        } else {
            item(subject.key) {
                Appear(Modifier.animateItem(), index) { SubjectCard(book, period, subject, goals, onSimulate, onForget, onGoals) }
            }
        }
    }
    if (period.headTeacherAppreciation.isNotBlank()) {
        item("head", span = StaggeredGridItemSpan.FullLine) {
            Column(Modifier.animateItem()) {
                SectionTitle("Appréciation du professeur principal")
                Surface(Modifier.fillMaxWidth(), RoundedCornerShape(20.dp), MaterialTheme.colorScheme.card) {
                    Column(Modifier.padding(16.dp), Arrangement.spacedBy(4.dp)) {
                        if (period.headTeacher.isNotBlank()) Text(period.headTeacher, style = MaterialTheme.typography.titleSmallEmphasized)
                        Text(period.headTeacherAppreciation, style = MaterialTheme.typography.bodyLarge)
                    }
                }
            }
        }
    }
}

@Composable
private fun SubjectCard(
    book: GradeBook,
    period: Period,
    subject: Subject,
    goals: List<GradeGoal>?,
    onSimulate: (SimulatedGrade) -> Unit,
    onForget: (String) -> Unit,
    onGoals: (List<GradeGoal>) -> Unit,
) {
    val container = LocalContainer.current
    val linked = LocalIntegrations.current
    val maxGrade = LocalUser.current.goalMaxGrade
    val colors = subjectColors(subject.name)
    var opened by remember { mutableStateOf<Grade?>(null) }
    var simulating by remember { mutableStateOf(false) }
    var aiming by remember { mutableStateOf(false) }
    val key = goalKey(period, subject)
    val goal = key?.of(goals)
    val presence by animateFloatAsState(if (subject.excluded) 0.5f else 1f, label = "matière comptée")
    Surface(
        Modifier.fillMaxWidth().animateContentSize(MaterialTheme.motionScheme.defaultEffectsSpec()),
        RoundedCornerShape(24.dp),
        MaterialTheme.colorScheme.card,
    ) {
        Column(Modifier.padding(start = 16.dp, top = 16.dp, end = 8.dp, bottom = 8.dp)) {
            Row(Modifier.fillMaxWidth().alpha(presence), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
                Surface(shape = RoundedCornerShape(16.dp), color = colors.container, contentColor = colors.content) {
                    RollingText(
                        fmtAverage(subject.average),
                        Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                        style = MaterialTheme.typography.titleLargeEmphasized,
                    )
                }
                Column(Modifier.weight(1f)) {
                    Text(
                        subjectTitle(subject.name),
                        style = MaterialTheme.typography.titleMediumEmphasized,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        listOfNotNull(
                            subject.classAverage?.let { "Classe : ${fmtGrade(it)}" },
                            "coef. ${fmtGrade(subject.coef)}",
                            subject.rank.takeIf { book.settings.moyenneRang && it.isNotBlank() }?.let { "rang $it/${subject.size}" },
                        ).joinToString(" • "),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            if (subject.grades.isNotEmpty()) {
                FlowRow(Modifier.padding(top = 12.dp, end = 8.dp), Arrangement.spacedBy(6.dp), Arrangement.spacedBy(6.dp)) {
                    subject.grades.sortedBy { it.date }.forEach { GradeChip(it) { opened = it } }
                }
            }
            if (goal != null) {
                val plan = remember(goal, subject.grades, maxGrade) { planGoal(subject.grades, goal.target, goal.coef, goal.tests, maxGrade) }
                val tone = MaterialTheme.colorScheme
                Tag(
                    goalLabel(goal, plan),
                    Modifier.padding(top = 12.dp),
                    container = if (plan.result == GoalResult.Impossible) tone.errorContainer else tone.secondaryContainer,
                    content = if (plan.result == GoalResult.Impossible) tone.onErrorContainer else tone.onSecondaryContainer,
                )
            }
            subject.appreciations.filter { it.isNotBlank() }.forEach {
                Text(it, Modifier.padding(top = 12.dp, end = 8.dp), style = MaterialTheme.typography.bodyMedium)
            }
            Row(Modifier.fillMaxWidth(), Arrangement.End) {
                IconButton({ simulating = true }) { PanelIcon(R.drawable.ic_add, "Simuler une note : ${subject.name}") }
                if (goals != null && key != null) {
                    IconButton({ aiming = true }) { PanelIcon(R.drawable.ic_flag, "Objectif de moyenne : ${subject.name}") }
                }
                IconButton({ container.preferences.toggleExcluded(excludedKey(period.key, subject.key)) }) {
                    PanelIcon(
                        if (subject.excluded) R.drawable.ic_visibility_off else R.drawable.ic_visibility,
                        if (subject.excluded) "Compter dans la moyenne : ${subject.name}" else "Retirer de la moyenne : ${subject.name}",
                    )
                }
            }
        }
    }
    opened?.let { grade ->
        GradeSheet(grade, onForget = if (grade.isReal) null else ({ onForget(grade.id) })) { opened = null }
    }
    if (simulating) SimulationSheet(period, subject, onSimulate) { simulating = false }
    val student = linked.school.selectedStudentId
    if (aiming && key != null && student != null) {
        val others = goals.orEmpty().filterNot { it.period == key.period && it.subject == key.subject }
        GoalSheet(
            subject,
            goal,
            onSave = { target, coef, tests ->
                val next = GradeGoal(key.period, key.subject, target, coef, tests)
                container.school.saveGoal(student, next)
                onGoals(others + next)
            },
            onDelete = {
                container.school.deleteGoal(student, key.period, key.subject)
                onGoals(others)
            },
            onClose = { aiming = false },
        )
    }
}

@Composable
private fun GradeChip(grade: Grade, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    Surface(
        onClick,
        Modifier.heightIn(min = 40.dp),
        shape = RoundedCornerShape(12.dp),
        color = if (grade.isReal) colors.surfaceContainerHighest else colors.tertiaryContainer,
        contentColor = if (grade.isReal) colors.onSurface else colors.onTertiaryContainer,
    ) {
        Row(Modifier.padding(horizontal = 12.dp, vertical = 4.dp).alpha(if (grade.isSignificant) 1f else 0.6f), Arrangement.spacedBy(4.dp), Alignment.CenterVertically) {
            GradeResult(grade, MaterialTheme.typography.titleMedium)
            if (grade.coef != 1.0) Text("×${fmtGrade(grade.coef)}", style = MaterialTheme.typography.labelSmall)
            grade.badges.firstOrNull()?.let { BadgeIcon(it, 20.dp) }
        }
    }
}

@Composable
private fun AllGrades(period: Period) {
    var opened by remember { mutableStateOf<Grade?>(null) }
    if (period.grades.isEmpty()) {
        MessageBox(R.drawable.ic_leaderboard, "Aucune note pour le moment")
        return
    }
    ItemGroup(period.grades) { grade, place ->
        PanelListItem(
            subjectTitle(grade.subjectName),
            place = place,
            text = listOfNotNull(grade.name, grade.date?.let(::fmtDayShort)).joinToString(" • "),
            trailing = {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp), horizontalAlignment = Alignment.End) {
                    GradeResult(grade, MaterialTheme.typography.titleMediumEmphasized)
                }
            },
            onClick = { opened = grade },
        )
    }
    opened?.let { GradeSheet(it) { opened = null } }
}

/** Écart à la moyenne de la classe, comme les points forts et faibles d'Ecole Directe Plus. */
@Composable
private fun Strengths(period: Period) {
    val rated = period.subjects.values.filter { !it.isCategory && it.average != null }
        .sortedByDescending { it.average!! - (it.classAverage ?: period.classGeneralAverage ?: 0.0) }
    if (rated.isEmpty()) return
    Column {
        SectionTitle("Vos points forts")
        ItemGroup(rated.take(3)) { subject, place -> StrengthItem(subject, place) }
        SectionTitle("Vos points faibles")
        ItemGroup(rated.takeLast(3).reversed()) { subject, place -> StrengthItem(subject, place) }
        Text(
            "Calculés selon la différence entre votre moyenne et celle de la classe.",
            Modifier.padding(8.dp),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun StrengthItem(subject: Subject, place: Place) {
    val gap = subject.classAverage?.let { subject.average!! - it }
    PanelListItem(
        subjectTitle(subject.name),
        place = place,
        text = gap?.let { "${if (it >= 0) "+" else "−"}${fmtGrade(abs(it))} par rapport à la classe" },
        trailing = { Text(fmtAverage(subject.average), style = MaterialTheme.typography.titleMediumEmphasized) },
    )
}

@Composable
private fun Badges(badges: Map<Badge, Int>) = Column {
    SectionTitle("Badges")
    ItemGroup(Badge.entries) { badge, place ->
        PanelListItem(
            badge.label,
            place = place,
            text = badge.description,
            leading = { BadgeIcon(badge) },
            trailing = { Text("${badges[badge] ?: 0}", style = MaterialTheme.typography.titleMediumEmphasized) },
        )
    }
}
