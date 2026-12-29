package app.panel.dashboard.ui.grades

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.panel.dashboard.R
import app.panel.dashboard.domain.Badge
import app.panel.dashboard.domain.Skill
import app.panel.dashboard.ui.components.PanelListItem
import app.panel.dashboard.ui.components.Place
import app.panel.dashboard.ui.components.ShapedIcon
import app.panel.dashboard.ui.theme.skillColor

@Composable
fun BadgeIcon(badge: Badge, size: Dp = 40.dp) {
    val colors = MaterialTheme.colorScheme
    val icon = when (badge) {
        Badge.STAR -> R.drawable.ic_star_filled
        Badge.BEST_STUDENT -> R.drawable.ic_trophy
        Badge.GREAT_STUDENT -> R.drawable.ic_thumb_up
        Badge.STONKS -> R.drawable.ic_trending_up
        Badge.KEEP_ON_FIRE -> R.drawable.ic_local_fire_department_filled
        Badge.MEH -> R.drawable.ic_drag_handle
    }
    val shape = when (badge) {
        Badge.STAR -> MaterialShapes.SoftBurst
        Badge.BEST_STUDENT -> MaterialShapes.Gem
        Badge.GREAT_STUDENT -> MaterialShapes.Cookie6Sided
        Badge.STONKS -> MaterialShapes.Arrow
        Badge.KEEP_ON_FIRE -> MaterialShapes.Flower
        Badge.MEH -> MaterialShapes.Pill
    }
    ShapedIcon(icon, shape = shape.toShape(), size = size, container = colors.tertiaryContainer, content = colors.onTertiaryContainer)
}

/** Pastille d'une compétence : couleur du niveau, ou simple cercle si elle n'est pas évaluée. */
@Composable
private fun SkillDot(level: Int?, size: Dp) = Box(
    if (level == null) {
        Modifier.size(size).border(size / 8, LocalContentColor.current.copy(alpha = 0.6f), CircleShape)
    } else {
        Modifier.size(size).background(skillColor(level), CircleShape)
    },
)

/** Une pastille par compétence de l'évaluation, comme sur le site. */
@Composable
fun SkillDots(skills: List<Skill>, modifier: Modifier = Modifier, size: Dp = 16.dp) {
    val description = skills.joinToString { "${it.title} : ${it.label}" }.ifEmpty { "Compétences non évaluées" }
    FlowRow(
        modifier.clearAndSetSemantics { contentDescription = description },
        Arrangement.spacedBy(size / 4),
        Arrangement.spacedBy(size / 4),
        maxItemsInEachRow = 5,
    ) {
        skills.map { it.level }.ifEmpty { listOf(null) }.forEach { SkillDot(it, size) }
    }
}

/** Compétence et son niveau, en couleur et en toutes lettres. */
@Composable
fun SkillItem(skill: Skill, place: Place) =
    PanelListItem(skill.title, place = place, text = skill.label, leading = { SkillDot(skill.level, 24.dp) })
