package app.panel.dashboard.ui.components

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.Easing
import androidx.compose.animation.core.FiniteAnimationSpec
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.material3.LinearWavyProgressIndicator
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp

/*
 * Mouvements communs à toutes les pages. Tous passent par les animations de Compose : « Supprimer les animations » dans
 * les réglages d'Android les coupe aussi.
 */

/** Décélération accentuée de Material 3 : ce qui arrive part vite et se pose doucement. */
private val Arriving = CubicBezierEasing(0.05f, 0.7f, 0.1f, 1f)
private val Leaving = CubicBezierEasing(0.3f, 0f, 0.8f, 0.15f)

/** Courbe accentuée de Material 3, `fast_out_extra_slow_in` d'Android : les deux précédentes, jointes à 1/6 du temps et 40 % du trajet. */
val Emphasized = Easing { if (it < 1 / 6f) 0.4f * Leaving.transform(it * 6) else 0.4f + 0.6f * Arriving.transform((it * 6 - 1) / 5) }
private const val APPEAR_MILLIS = 350
private const val STAGGER_MILLIS = 35
private const val MAX_STAGGER = 8

/** Attente avant de montrer la barre d'activité : une réponse rapide ne la fait pas clignoter. */
private const val PATIENCE_MILLIS = 300

/** Avancement d'une arrivée, de 0 à 1 : jouée une fois, pas à chaque retour sur la page ni en défilant. */
@Composable
fun rememberArrival(millis: Int = APPEAR_MILLIS, delayMillis: Int = 0): () -> Float {
    var played by rememberSaveable { mutableStateOf(false) }
    val progress = remember { Animatable(if (played) 1f else 0f) }
    LaunchedEffect(Unit) {
        played = true
        progress.animateTo(1f, tween(millis, delayMillis, Arriving))
    }
    return { progress.value }
}

/** Contenu qui monte et se dévoile à son arrivée ; [index] décale les éléments d'une liste, l'un après l'autre. */
@Composable
fun Appear(modifier: Modifier = Modifier, index: Int = 0, rise: Dp = 24.dp, content: @Composable () -> Unit) {
    val progress = rememberArrival(delayMillis = index.coerceAtMost(MAX_STAGGER) * STAGGER_MILLIS)
    Box(
        modifier.graphicsLayer {
            alpha = progress()
            translationY = (1f - progress()) * rise.toPx()
        },
        propagateMinConstraints = true,
    ) { content() }
}

/** Forme qui grandit en tournant, avec le rebond de Material 3 Expressive. */
@Composable
fun PopIn(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    var played by rememberSaveable { mutableStateOf(false) }
    val scale = remember { Animatable(if (played) 1f else 0.4f) }
    val spring = MaterialTheme.motionScheme.slowSpatialSpec<Float>()
    LaunchedEffect(Unit) {
        played = true
        scale.animateTo(1f, spring)
    }
    Box(
        modifier.graphicsLayer {
            scaleX = scale.value
            scaleY = scale.value
            rotationZ = (scale.value - 1f) * 90f
        },
    ) { content() }
}

/** Fondu enchaîné : l'ancien contenu s'efface avant que le nouveau n'arrive, et la hauteur suit. */
fun fadeThrough(): ContentTransform =
    ContentTransform(fadeIn(tween(220, 90)), fadeOut(tween(90)), sizeTransform = SizeTransform(clip = false))

/** Passage à une vue voisine : [forward] la fait venir de la droite. */
fun slideThrough(forward: Boolean, slide: FiniteAnimationSpec<IntOffset>): ContentTransform {
    val side = if (forward) 1 else -1
    return ContentTransform(
        slideInHorizontally(slide) { side * it / 6 } + fadeIn(tween(220, 60)),
        slideOutHorizontally(slide) { -side * it / 6 } + fadeOut(tween(90)),
        sizeTransform = null,
    )
}

/** Donnée attendue : [skeleton] tant qu'elle est nulle, puis un fondu vers [content]. */
@Composable
fun <T : Any> Arrival(
    value: T?,
    modifier: Modifier = Modifier,
    skeleton: @Composable () -> Unit = { SkeletonList() },
    content: @Composable (T) -> Unit,
) = AnimatedContent(value, modifier, { fadeThrough() }, contentKey = { it != null }, label = "arrivée") { shown ->
    if (shown == null) skeleton() else content(shown)
}

/** Texte court qui change en place : titre, compteur, moyenne. */
@Composable
fun RollingText(text: String, modifier: Modifier = Modifier, style: TextStyle = LocalTextStyle.current) = AnimatedContent(
    text,
    modifier,
    {
        (slideInVertically { it / 2 } + fadeIn(tween(220, 60))) togetherWith
            (slideOutVertically { -it / 2 } + fadeOut(tween(120))) using SizeTransform(clip = false)
    },
    label = "texte",
) { Text(it, style = style, maxLines = 1, overflow = TextOverflow.Ellipsis) }

/** Texte d'un bouton ; l'indicateur de Material 3 Expressive le remplace pendant l'attente. */
@Composable
fun BusyLabel(text: String, busy: Boolean, style: TextStyle = LocalTextStyle.current, size: Dp = 24.dp) = AnimatedContent(
    busy,
    transitionSpec = { fadeThrough() },
    contentAlignment = Alignment.Center,
    label = "attente",
) { waiting ->
    if (waiting) {
        LoadingIndicator(Modifier.size(size).semantics { contentDescription = "En cours" }, color = LocalContentColor.current)
    } else {
        Text(text, style = style)
    }
}

/** Actions envoyées à Panel et encore sans réponse, quelle que soit la page. */
@Stable
class PendingActions {
    private var count by mutableIntStateOf(0)
    val any get() = count > 0

    suspend fun <T> track(block: suspend () -> T): T {
        count++
        try {
            return block()
        } finally {
            count--
        }
    }
}

val LocalPendingActions = staticCompositionLocalOf { PendingActions() }

/** Vague sous la barre du haut : une requête est en cours. Elle flotte sur le contenu, sans le décaler. */
@Composable
fun ActivityBar(active: Boolean, modifier: Modifier = Modifier) = Box(modifier.fillMaxWidth().height(0.dp)) {
    AnimatedVisibility(
        active,
        Modifier.wrapContentHeight(Alignment.Top, unbounded = true),
        enter = fadeIn(tween(200, PATIENCE_MILLIS)),
        exit = fadeOut(tween(200)),
        label = "activité",
    ) {
        LinearWavyProgressIndicator(
            Modifier.fillMaxWidth().padding(horizontal = PagePadding).semantics { contentDescription = "Actualisation" },
        )
    }
}
