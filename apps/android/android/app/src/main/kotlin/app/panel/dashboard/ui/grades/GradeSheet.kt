package app.panel.dashboard.ui.grades

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import app.panel.dashboard.R
import app.panel.dashboard.data.model.SchoolDocument
import app.panel.dashboard.domain.Grade
import app.panel.dashboard.domain.capitalized
import app.panel.dashboard.domain.fmtDayLong
import app.panel.dashboard.domain.fmtGrade
import app.panel.dashboard.domain.gradePhrase
import app.panel.dashboard.domain.subjectTitle
import app.panel.dashboard.ui.components.FileItem
import app.panel.dashboard.ui.components.ItemGroup
import app.panel.dashboard.ui.components.PanelListItem
import app.panel.dashboard.ui.components.PanelSheet
import app.panel.dashboard.ui.components.SecondaryButton
import app.panel.dashboard.ui.components.SectionTitle
import app.panel.dashboard.ui.components.Tag
import app.panel.dashboard.ui.components.plannerState

/** Détail d'une note. */
@Composable
fun GradeSheet(grade: Grade, onForget: (() -> Unit)? = null, onClose: () -> Unit) = PanelSheet(
    onClose,
    grade.name,
    subjectTitle(grade.subjectName),
) {
    val colors = MaterialTheme.colorScheme
    Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(16.dp), Alignment.CenterVertically) {
        if (grade.skillsOnly) {
            SkillDots(grade.skills, Modifier.weight(1f), 28.dp)
        } else {
            GradeText(grade, Modifier.weight(1f), MaterialTheme.typography.displayMediumEmphasized)
        }
        grade.classAverage?.let { AverageBlock("Classe", fmtGrade(it)) }
    }
    gradePhrase(grade, plannerState().today)?.let {
        Text(it, style = MaterialTheme.typography.bodyLarge, color = colors.onSurfaceVariant)
    }
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Tag("Coefficient ${fmtGrade(grade.coef)}")
        if (grade.type.isNotBlank()) Tag(grade.type)
        if (!grade.isSignificant) Tag("Non significative", container = colors.surfaceContainerHighest, content = colors.onSurfaceVariant)
        if (!grade.isReal) Tag("Simulée", container = colors.tertiaryContainer, content = colors.onTertiaryContainer)
    }
    val facts = listOfNotNull(
        grade.date?.let { "Date" to capitalized(fmtDayLong(it)) },
        grade.entryDate?.let { "Saisie" to capitalized(fmtDayLong(it)) },
        grade.classMin?.let { "Note la plus basse" to fmtGrade(it) },
        grade.classMax?.let { "Note la plus haute" to fmtGrade(it) },
    )
    ItemGroup(facts) { (label, value), place ->
        PanelListItem(label, place = place, trailing = { Text(value, style = MaterialTheme.typography.labelLargeEmphasized) })
    }
    if (grade.comment.isNotBlank()) {
        SectionTitle("Commentaire")
        Text(grade.comment, style = MaterialTheme.typography.bodyLarge)
    }
    if (grade.badges.isNotEmpty()) {
        SectionTitle("Points forts")
        ItemGroup(grade.badges.toList()) { badge, place ->
            PanelListItem(badge.label, place = place, text = badge.description, leading = { BadgeIcon(badge) })
        }
    }
    if (grade.skills.isNotEmpty()) {
        SectionTitle("Compétences")
        ItemGroup(grade.skills) { skill, place -> SkillItem(skill, place) }
    }
    val files = listOfNotNull(
        grade.subjectFile.ifBlank { null }?.let { SchoolDocument(it, "Sujet", type = "NODEVOIR") },
        grade.correctionFile.ifBlank { null }?.let { SchoolDocument(it, "Corrigé", type = "NODEVOIR") },
    )
    if (files.isNotEmpty()) {
        SectionTitle("Documents")
        ItemGroup(files) { file, place -> FileItem(file, place, grade.id.toLongOrNull()) }
    }
    if (onForget != null) {
        SecondaryButton(
            "Retirer cette note simulée",
            {
                onForget()
                onClose()
            },
            Modifier.fillMaxWidth(),
            R.drawable.ic_delete,
        )
    }
}
