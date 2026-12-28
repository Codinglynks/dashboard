package app.panel.dashboard.ui.mail

import androidx.annotation.DrawableRes
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.FloatingToolbarDefaults
import androidx.compose.material3.HorizontalFloatingToolbar
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SegmentedListItem
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.SwipeToDismissBoxValue
import androidx.compose.material3.Text
import androidx.compose.material3.rememberSwipeToDismissBoxState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.panel.dashboard.R
import app.panel.dashboard.domain.initials
import app.panel.dashboard.ui.components.MessageBox
import app.panel.dashboard.ui.components.PanelIcon
import app.panel.dashboard.ui.components.Place
import app.panel.dashboard.ui.components.Tag
import app.panel.dashboard.ui.theme.card
import app.panel.dashboard.ui.theme.subjectColors
import kotlinx.coroutines.launch

/** Largeur à partir de laquelle la liste et le message sont côte à côte. */
private val TwoPaneWidth = 840.dp

/**
 * Changements faits en lisant un message, visibles tout de suite dans la liste. Un dossier relu depuis le serveur
 * efface les siens.
 */
@Stable
class MailEdits {
    private val unread = mutableStateMapOf<String, Boolean>()
    private val removed = mutableStateMapOf<String, Unit>()

    /** La liste est à relire en y revenant. */
    var stale by mutableStateOf(false)

    fun isUnread(id: String, known: Boolean) = unread[id] ?: known

    fun isRemoved(folder: String, id: String) = "$folder/$id" in removed

    fun setUnread(id: String, value: Boolean) {
        unread[id] = value
    }

    fun remove(folder: String, id: String) {
        removed["$folder/$id"] = Unit
        stale = true
    }

    fun settle(folder: String) {
        removed.keys.removeAll { it.startsWith("$folder/") }
        unread.clear()
    }
}

val LocalMailEdits = staticCompositionLocalOf { MailEdits() }

@Composable
fun Monogram(name: String) {
    val colors = subjectColors(name)
    val text = initials(name)
    Box(Modifier.size(40.dp).clip(CircleShape).background(colors.container).clearAndSetSemantics { }, Alignment.Center) {
        if (text.isEmpty()) {
            PanelIcon(R.drawable.ic_person, tint = colors.content, modifier = Modifier.size(24.dp))
        } else {
            Text(text, color = colors.content, style = MaterialTheme.typography.titleSmallEmphasized)
        }
    }
}

/** Ligne d'une boîte : auteur, objet, date ; un balayage range le message. */
@Composable
fun MailRow(
    author: String,
    subject: String,
    date: String,
    unread: Boolean,
    place: Place,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    selected: Boolean = false,
    hasFiles: Boolean = false,
    count: Int = 1,
    badge: String? = null,
    badgeUrgent: Boolean = false,
    swipeLabel: String? = null,
    @DrawableRes swipeIcon: Int = R.drawable.ic_archive,
    onSwipe: () -> Unit = {},
) {
    val colors = MaterialTheme.colorScheme
    val weight = if (unread) FontWeight.Bold else FontWeight.Normal
    val shapes = ListItemDefaults.segmentedShapes(place.index, place.count)
    val row: @Composable () -> Unit = {
        SegmentedListItem(
            selected = selected,
            onClick = onClick,
            shapes = shapes,
            colors = ListItemDefaults.segmentedColors(containerColor = colors.card),
            modifier = Modifier.semantics {
                if (unread) stateDescription = "Non lu"
                if (swipeLabel != null) customActions = listOf(CustomAccessibilityAction(swipeLabel) { onSwipe(); true })
            },
            leadingContent = { Monogram(author) },
            trailingContent = {
                Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(date, style = MaterialTheme.typography.labelMedium, color = if (unread) colors.primary else colors.onSurfaceVariant)
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                        if (hasFiles) PanelIcon(R.drawable.ic_attach_file, "Pièce jointe", Modifier.size(18.dp))
                        AnimatedVisibility(unread, enter = scaleIn(), exit = scaleOut()) {
                            Box(Modifier.size(10.dp).clip(CircleShape).background(colors.primary))
                        }
                    }
                }
            },
            supportingContent = {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(subject.ifBlank { "(sans objet)" }, fontWeight = weight, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    if (badge != null) {
                        Tag(
                            badge,
                            container = if (badgeUrgent) colors.errorContainer else colors.tertiaryContainer,
                            content = if (badgeUrgent) colors.onErrorContainer else colors.onTertiaryContainer,
                        )
                    }
                }
            },
        ) {
            Text(
                if (count > 1) "$author ($count)" else author.ifBlank { "Expéditeur inconnu" },
                fontWeight = weight,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
    if (swipeLabel == null) return Box(modifier) { row() }
    val state = rememberSwipeToDismissBoxState()
    val scope = rememberCoroutineScope()
    SwipeToDismissBox(
        state,
        backgroundContent = {
            // Pendant le geste seulement : la ligne n'a pas toujours les mêmes arrondis.
            if (state.dismissDirection == SwipeToDismissBoxValue.Settled) return@SwipeToDismissBox
            Row(
                Modifier.fillMaxSize().clip(shapes.shape).background(colors.tertiaryContainer).padding(horizontal = 24.dp),
                Arrangement.spacedBy(8.dp, Alignment.End),
                Alignment.CenterVertically,
            ) {
                Text(swipeLabel, color = colors.onTertiaryContainer, style = MaterialTheme.typography.labelLarge)
                PanelIcon(swipeIcon, tint = colors.onTertiaryContainer)
            }
        },
        modifier = modifier,
        enableDismissFromStartToEnd = false,
        onDismiss = {
            // Refusé par le serveur, le message reste : la ligne revient à sa place.
            scope.launch { state.snapTo(SwipeToDismissBoxValue.Settled) }
            onSwipe()
        },
    ) { row() }
}

@Composable
fun SearchField(value: String, onChange: (String) -> Unit, modifier: Modifier = Modifier, label: String = "Rechercher") = OutlinedTextField(
    value,
    onChange,
    modifier,
    placeholder = { Text(label) },
    leadingIcon = { PanelIcon(R.drawable.ic_search) },
    trailingIcon = if (value.isEmpty()) null else ({ IconButton({ onChange("") }) { PanelIcon(R.drawable.ic_close, "Effacer la recherche") } }),
    singleLine = true,
    shape = CircleShape,
)

/** Actions d'un message ouvert, sur une barre flottante ; [reply] est l'action principale. */
@Composable
fun ReaderToolbar(onReply: (() -> Unit)?, modifier: Modifier = Modifier, actions: @Composable RowScope.() -> Unit) {
    if (onReply == null) {
        HorizontalFloatingToolbar(expanded = true, modifier = modifier, content = actions)
    } else {
        HorizontalFloatingToolbar(
            expanded = true,
            floatingActionButton = {
                FloatingToolbarDefaults.VibrantFloatingActionButton(onReply) { PanelIcon(R.drawable.ic_reply, "Répondre") }
            },
            modifier = modifier,
            content = actions,
        )
    }
}

@Composable
fun ToolbarAction(@DrawableRes icon: Int, label: String, onClick: () -> Unit) = IconButton(onClick) { PanelIcon(icon, label) }

/** Liste seule sur téléphone ; liste et message côte à côte sur grand écran. */
@Composable
fun MailPanes(list: @Composable (wide: Boolean) -> Unit, reader: (@Composable () -> Unit)?) = BoxWithConstraints(Modifier.fillMaxSize()) {
    if (maxWidth < TwoPaneWidth) {
        list(false)
        return@BoxWithConstraints
    }
    val paneWidth = maxWidth * 0.42f
    Row(Modifier.fillMaxSize()) {
        Box(Modifier.width(paneWidth).fillMaxHeight()) { list(true) }
        Box(
            Modifier.weight(1f).fillMaxHeight().padding(top = 8.dp, end = 16.dp, bottom = 16.dp)
                .clip(RoundedCornerShape(28.dp)).background(MaterialTheme.colorScheme.card),
        ) {
            if (reader != null) {
                reader()
            } else {
                MessageBox(R.drawable.ic_mail, "Sélectionnez un message pour le lire ici", Modifier.align(Alignment.Center))
            }
        }
    }
}
