package app.panel.dashboard.ui.components

import androidx.annotation.DrawableRes
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.panel.dashboard.R
import app.panel.dashboard.data.api.ApiException
import app.panel.dashboard.data.api.userMessage

@Composable
fun PanelIcon(
    @DrawableRes icon: Int,
    description: String? = null,
    modifier: Modifier = Modifier,
    tint: Color = LocalContentColor.current,
) = Icon(painterResource(icon), description, modifier, tint)

/** Icône dans une forme de Material 3 Expressive. */
@Composable
fun ShapedIcon(
    @DrawableRes icon: Int,
    modifier: Modifier = Modifier,
    shape: Shape = MaterialShapes.Cookie9Sided.toShape(),
    size: Dp = 40.dp,
    container: Color = MaterialTheme.colorScheme.secondaryContainer,
    content: Color = MaterialTheme.colorScheme.onSecondaryContainer,
) = Box(modifier.size(size).clip(shape).background(container), Alignment.Center) {
    PanelIcon(icon, tint = content, modifier = Modifier.size(size * 0.55f))
}

/** Attente sans silhouette connue ; une liste ou un texte attendu prend plutôt un [Skeleton]. */
@Composable
fun LoadingBox(modifier: Modifier = Modifier) =
    Box(modifier.fillMaxWidth().heightIn(min = 160.dp), Alignment.Center) {
        PopIn { LoadingIndicator(Modifier.size(56.dp).semantics { contentDescription = "Chargement" }) }
    }

/** Page ou section vide, en erreur ou à configurer. */
@Composable
fun MessageBox(
    @DrawableRes icon: Int,
    title: String,
    modifier: Modifier = Modifier,
    text: String? = null,
    action: String? = null,
    onAction: () -> Unit = {},
) = Appear(modifier) { MessageColumn(icon, title, text, action, onAction) }

@Composable
private fun MessageColumn(@DrawableRes icon: Int, title: String, text: String?, action: String?, onAction: () -> Unit) = Column(
    Modifier.fillMaxWidth().padding(horizontal = 32.dp, vertical = 24.dp),
    Arrangement.spacedBy(12.dp),
    Alignment.CenterHorizontally,
) {
    PopIn { ShapedIcon(icon, size = 72.dp) }
    Text(
        title,
        style = MaterialTheme.typography.titleLargeEmphasized,
        textAlign = TextAlign.Center,
        modifier = Modifier.padding(top = 4.dp),
    )
    if (text != null) {
        Text(
            text,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
            modifier = Modifier.widthIn(max = 420.dp),
        )
    }
    if (action != null) FilledTonalButton(onAction, Modifier.padding(top = 4.dp)) { Text(action) }
}

@Composable
fun ErrorBox(error: ApiException, onRetry: () -> Unit, modifier: Modifier = Modifier) = MessageBox(
    icon = if (error.isOffline) R.drawable.ic_cloud_off else R.drawable.ic_error,
    title = if (error.isOffline) "Vous êtes hors ligne" else "Chargement impossible",
    text = error.userMessage(),
    action = "Réessayer",
    onAction = onRetry,
    modifier = modifier,
)

/** Contenu d'une lecture : la donnée déjà connue reste affichée pendant un nouvel essai. */
@Composable
fun <T : Any> LoaderContent(loader: Loader<T>, modifier: Modifier = Modifier, content: @Composable (T) -> Unit) {
    val data = loader.data
    val error = loader.error
    when {
        data != null -> content(data)
        error != null -> ErrorBox(error, loader::reload, modifier)
        else -> SkeletonList(modifier)
    }
}

enum class Tone { INFO, WARNING, ERROR }

/** Avertissement dans la page. */
@Composable
fun Notice(
    text: String,
    modifier: Modifier = Modifier,
    tone: Tone = Tone.WARNING,
    title: String? = null,
    @DrawableRes icon: Int = if (tone == Tone.INFO) R.drawable.ic_info else R.drawable.ic_warning,
    action: String? = null,
    onAction: () -> Unit = {},
) {
    val colors = MaterialTheme.colorScheme
    val (container, content) = when (tone) {
        Tone.INFO -> colors.secondaryContainer to colors.onSecondaryContainer
        Tone.WARNING -> colors.tertiaryContainer to colors.onTertiaryContainer
        Tone.ERROR -> colors.errorContainer to colors.onErrorContainer
    }
    Surface(
        modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite },
        RoundedCornerShape(20.dp),
        container,
        content,
    ) {
        Row(
            Modifier.padding(start = 16.dp, end = 8.dp, top = 12.dp, bottom = 12.dp),
            Arrangement.spacedBy(12.dp),
            Alignment.CenterVertically,
        ) {
            PanelIcon(icon)
            Column(Modifier.weight(1f)) {
                if (title != null) Text(title, style = MaterialTheme.typography.titleSmallEmphasized)
                Text(text, style = MaterialTheme.typography.bodyMedium)
            }
            if (action != null) {
                TextButton(onAction, colors = ButtonDefaults.textButtonColors(contentColor = content)) { Text(action) }
            }
        }
    }
}

/** Refus d'un formulaire, juste au-dessus de son bouton. */
@Composable
fun FormError(message: String?, modifier: Modifier = Modifier) {
    // Le dernier message reste écrit pendant que l'avertissement se referme.
    var last by remember { mutableStateOf("") }
    if (message != null) last = message
    AnimatedVisibility(message != null, modifier, fadeIn() + expandVertically(), fadeOut() + shrinkVertically(), "refus") {
        Notice(last, tone = Tone.ERROR, icon = R.drawable.ic_error)
    }
}

/** Bouton principal ; l'attente y remplace le texte. */
@Composable
fun SubmitButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    busy: Boolean = false,
    enabled: Boolean = true,
    destructive: Boolean = false,
) {
    val colors = MaterialTheme.colorScheme
    Button(
        onClick = { if (!busy) onClick() },
        modifier = modifier.heightIn(min = ButtonDefaults.MediumContainerHeight),
        enabled = enabled,
        shapes = ButtonDefaults.shapesFor(ButtonDefaults.MediumContainerHeight),
        contentPadding = ButtonDefaults.contentPaddingFor(ButtonDefaults.MediumContainerHeight),
        colors = if (destructive) ButtonDefaults.buttonColors(colors.error, colors.onError) else ButtonDefaults.buttonColors(),
    ) {
        BusyLabel(text, busy, MaterialTheme.typography.titleMedium, 28.dp)
    }
}
