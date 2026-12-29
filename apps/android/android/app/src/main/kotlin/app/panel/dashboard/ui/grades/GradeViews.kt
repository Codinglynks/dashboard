package app.panel.dashboard.ui.grades

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.panel.dashboard.data.repo.LoadedGrades
import app.panel.dashboard.domain.Grade
import app.panel.dashboard.domain.GradeBook
import app.panel.dashboard.domain.SimulatedGrade
import app.panel.dashboard.domain.fmtDayShort
import app.panel.dashboard.domain.fmtGrade
import app.panel.dashboard.domain.gradeBook
import app.panel.dashboard.domain.subjectTitle
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.theme.subjectColors

@Composable
fun rememberGradeBook(loaded: LoadedGrades, simulated: List<SimulatedGrade> = emptyList()): GradeBook {
    val excluded by LocalContainer.current.preferences.excludedSubjects.collectAsStateWithLifecycle()
    return remember(loaded, excluded, simulated) { gradeBook(loaded.raw, excluded, simulated) }
}

/** Note et son barème, ou la note ramenée sur 20 si l'utilisateur préfère. */
@Composable
fun GradeText(grade: Grade, modifier: Modifier = Modifier, style: TextStyle = MaterialTheme.typography.titleLargeEmphasized) {
    val display by LocalContainer.current.preferences.display.collectAsStateWithLifecycle()
    val value = grade.value
    val uniform = display.uniformScale && value != null && grade.scale != 20.0
    val shown = if (uniform) fmtGrade(value!! * 20 / grade.scale) else grade.label
    val scale = if (value == null) null else if (uniform) 20.0 else grade.scale
    Text(
        buildAnnotatedString {
            append(shown)
            if (scale != null) withStyle(SpanStyle(fontSize = style.fontSize * 0.62f)) { append("/${fmtGrade(scale)}") }
        },
        modifier,
        style = style,
        maxLines = 1,
    )
}

/** Note, puis les pastilles de ses compétences ; les pastilles seules si l'évaluation n'est pas notée. */
@Composable
fun GradeResult(grade: Grade, style: TextStyle) {
    if (!grade.skillsOnly) GradeText(grade, style = style)
    if (grade.skillsOnly || grade.skills.isNotEmpty()) SkillDots(grade.skills)
}

@Composable
fun GradeCard(grade: Grade, onClick: () -> Unit) {
    val colors = subjectColors(grade.subjectName)
    Surface(onClick, Modifier.width(168.dp), shape = RoundedCornerShape(24.dp), color = colors.container, contentColor = colors.content) {
        Column(Modifier.padding(16.dp), Arrangement.spacedBy(4.dp)) {
            FlowRow(
                Modifier.heightIn(min = 36.dp),
                Arrangement.spacedBy(8.dp),
                Arrangement.spacedBy(4.dp),
                itemVerticalAlignment = Alignment.CenterVertically,
            ) { GradeResult(grade, MaterialTheme.typography.headlineMediumEmphasized) }
            Text(
                subjectTitle(grade.subjectName),
                style = MaterialTheme.typography.titleSmallEmphasized,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(grade.name, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
            grade.date?.let { Text(fmtDayShort(it), style = MaterialTheme.typography.labelMedium) }
        }
    }
}

/** Moyenne et son libellé. */
@Composable
fun AverageBlock(label: String, value: String, modifier: Modifier = Modifier) = Row(
    modifier,
    Arrangement.spacedBy(8.dp),
    Alignment.CenterVertically,
) {
    Column(Modifier.widthIn(min = 72.dp)) {
        Text(value, style = MaterialTheme.typography.headlineSmallEmphasized)
        Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}
