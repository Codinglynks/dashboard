package app.panel.dashboard.ui.components

import androidx.compose.animation.animateBounds
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SegmentedListItem
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.LookaheadScope
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.panel.dashboard.R
import app.panel.dashboard.ui.theme.card

/** Position d'un élément dans son groupe : ses coins sont arrondis aux extrémités (listes de Material 3 Expressive). */
data class Place(val index: Int = 0, val count: Int = 1)

@Composable
fun SectionTitle(
    text: String,
    modifier: Modifier = Modifier,
    action: String? = null,
    onAction: () -> Unit = {},
) = Row(
    modifier.fillMaxWidth().heightIn(min = 48.dp).padding(start = 8.dp),
    Arrangement.SpaceBetween,
    Alignment.CenterVertically,
) {
    Text(
        text,
        style = MaterialTheme.typography.titleMediumEmphasized,
        color = MaterialTheme.colorScheme.primary,
        modifier = Modifier.weight(1f).semantics { heading() },
    )
    if (action != null) TextButton(onAction) { Text(action) }
}

/**
 * Groupe de lignes, avec l'écart prévu entre deux éléments : elles arrivent l'une après l'autre. Avec [key], celles qui
 * restent glissent à leur nouvelle place quand une autre s'en va ; à réserver aux listes qui se vident, car ces lignes ne
 * se voient pas tant que la page elle-même se déplace.
 */
@Composable
fun <T> ItemGroup(items: List<T>, modifier: Modifier = Modifier, key: ((T) -> Any)? = null, row: @Composable (T, Place) -> Unit) {
    if (key == null) {
        Column(modifier.fillMaxWidth(), Arrangement.spacedBy(ListItemDefaults.SegmentedGap)) {
            items.forEachIndexed { index, item -> Appear(index = index) { row(item, Place(index, items.size)) } }
        }
        return
    }
    LookaheadScope {
        Column(
            modifier.fillMaxWidth().animateContentSize(MaterialTheme.motionScheme.defaultEffectsSpec()),
            Arrangement.spacedBy(ListItemDefaults.SegmentedGap),
        ) {
            items.forEachIndexed { index, item ->
                key(key(item)) {
                    Appear(Modifier.animateBounds(this@LookaheadScope), index) { row(item, Place(index, items.size)) }
                }
            }
        }
    }
}

@Composable
fun PanelListItem(
    title: String,
    modifier: Modifier = Modifier,
    place: Place = Place(),
    overline: String? = null,
    text: String? = null,
    textColor: Color = Color.Unspecified,
    maxTitleLines: Int = 2,
    leading: @Composable (() -> Unit)? = null,
    trailing: @Composable (() -> Unit)? = null,
    onLongClick: (() -> Unit)? = null,
    onLongClickLabel: String? = null,
    selected: Boolean = false,
    enabled: Boolean = true,
    onClick: (() -> Unit)? = null,
) {
    val shapes = ListItemDefaults.segmentedShapes(place.index, place.count)
    val supporting: @Composable (() -> Unit)? = text?.takeIf { it.isNotBlank() }?.let {
        { Text(it, color = textColor, maxLines = 3, overflow = TextOverflow.Ellipsis) }
    }
    val over: @Composable (() -> Unit)? = overline?.let { { Text(it, maxLines = 1, overflow = TextOverflow.Ellipsis) } }
    val content: @Composable () -> Unit = { Text(title, maxLines = maxTitleLines, overflow = TextOverflow.Ellipsis) }
    val width = modifier.fillMaxWidth()
    val colors = ListItemDefaults.segmentedColors(containerColor = MaterialTheme.colorScheme.card)
    when {
        onClick == null -> SegmentedListItem(
            shapes = shapes, modifier = width, enabled = enabled, leadingContent = leading, trailingContent = trailing,
            overlineContent = over, supportingContent = supporting, colors = colors, content = content,
        )
        selected -> SegmentedListItem(
            selected = true, onClick = onClick, shapes = shapes, modifier = width, enabled = enabled,
            leadingContent = leading, trailingContent = trailing, overlineContent = over, supportingContent = supporting,
            onLongClick = onLongClick, onLongClickLabel = onLongClickLabel, colors = colors, content = content,
        )
        else -> SegmentedListItem(
            onClick = onClick, shapes = shapes, modifier = width, enabled = enabled, leadingContent = leading,
            trailingContent = trailing, overlineContent = over, supportingContent = supporting,
            onLongClick = onLongClick, onLongClickLabel = onLongClickLabel, colors = colors, content = content,
        )
    }
}

/** Réglage à activer : toute la ligne bascule l'interrupteur. */
@Composable
fun SwitchItem(
    title: String,
    checked: Boolean,
    onChange: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
    place: Place = Place(),
    text: String? = null,
    enabled: Boolean = true,
    leading: @Composable (() -> Unit)? = null,
) = SegmentedListItem(
    checked = checked,
    onCheckedChange = onChange,
    shapes = ListItemDefaults.segmentedShapes(place.index, place.count).let { it.copy(selectedShape = it.shape) },
    modifier = modifier.fillMaxWidth(),
    enabled = enabled,
    leadingContent = leading,
    supportingContent = text?.let { { Text(it) } },
    colors = ListItemDefaults.segmentedColors(
        containerColor = MaterialTheme.colorScheme.card,
        selectedContainerColor = MaterialTheme.colorScheme.card,
        selectedContentColor = MaterialTheme.colorScheme.onSurface,
    ),
    trailingContent = {
        Switch(
            checked = checked,
            onCheckedChange = null,
            enabled = enabled,
            thumbContent = if (checked) ({ PanelIcon(R.drawable.ic_check, modifier = Modifier.padding(4.dp)) }) else null,
        )
    },
) { Text(title) }

/** Étiquette courte : priorité, contrôle, heure… */
@Composable
fun Tag(
    text: String,
    modifier: Modifier = Modifier,
    container: Color = MaterialTheme.colorScheme.secondaryContainer,
    content: Color = MaterialTheme.colorScheme.onSecondaryContainer,
) = Surface(modifier, CircleShape, container, content) {
    Text(
        text,
        style = MaterialTheme.typography.labelMediumEmphasized,
        maxLines = 1,
        modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
    )
}
