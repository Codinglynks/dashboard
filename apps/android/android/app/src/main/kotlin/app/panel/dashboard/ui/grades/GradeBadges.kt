package app.panel.dashboard.ui.grades

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.layout.Box
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.panel.dashboard.R
import app.panel.dashboard.domain.Badge
import app.panel.dashboard.domain.Skill
import app.panel.dashboard.ui.components.PanelListItem
import app.panel.dashboard.ui.components.Place
import app.panel.dashboard.ui.components.ShapedIcon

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

/** Niveau d'une compétence, en points et en toutes lettres. */
@Composable
fun SkillItem(skill: Skill, place: Place) {
    val colors = MaterialTheme.colorScheme
    PanelListItem(
        skill.name.ifBlank { skill.description },
        place = place,
        text = skill.label,
        trailing = {
            Row(Modifier.semantics { contentDescription = skill.label }, Arrangement.spacedBy(4.dp)) {
                repeat(4) { index ->
                    val reached = index < (skill.level ?: 0)
                    Box(Modifier.size(10.dp).background(if (reached) colors.primary else colors.surfaceContainerHighest, CircleShape))
                }
            }
        },
    )
}
