package app.panel.dashboard.ui.components

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.State
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.unit.dp
import app.panel.dashboard.ui.theme.card

private val LocalSweep = compositionLocalOf<State<Float>> { mutableFloatStateOf(0f) }

/** Silhouette d'un contenu attendu, parcourue par un reflet. Un lecteur d'écran n'entend que « Chargement ». */
@Composable
fun Skeleton(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    val sweep = rememberInfiniteTransition("squelette")
        .animateFloat(-0.5f, 1.5f, infiniteRepeatable(tween(1400, easing = LinearEasing)), "reflet")
    CompositionLocalProvider(LocalSweep provides sweep) {
        Box(modifier.clearAndSetSemantics { contentDescription = "Chargement" }, propagateMinConstraints = true) { content() }
    }
}

/** Pièce d'un [Skeleton] : texte, image ou carte à venir. */
@Composable
fun Bone(modifier: Modifier = Modifier, shape: Shape = CircleShape) {
    val sweep = LocalSweep.current
    val color = MaterialTheme.colorScheme.onSurfaceVariant
    Box(
        modifier.clip(shape).drawBehind {
            val span = 360.dp.toPx()
            val x = sweep.value * span
            drawRect(
                Brush.linearGradient(
                    listOf(color.copy(alpha = 0.12f), color.copy(alpha = 0.26f), color.copy(alpha = 0.12f)),
                    Offset(x - span / 3, 0f),
                    Offset(x + span / 3, span / 6),
                ),
            )
        },
    )
}

private val TITLES = listOf(0.55f, 0.7f, 0.45f)
private val DETAILS = listOf(0.8f, 0.5f, 0.65f)

/** Liste à venir, aux mesures de [PanelListItem]. */
@Composable
fun SkeletonList(modifier: Modifier = Modifier, rows: Int = 3) = Skeleton(modifier) {
    Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(ListItemDefaults.SegmentedGap)) {
        repeat(rows) { index ->
            Surface(
                Modifier.fillMaxWidth(),
                ListItemDefaults.segmentedShapes(index, rows).shape,
                MaterialTheme.colorScheme.card,
            ) {
                Row(Modifier.padding(16.dp), Arrangement.spacedBy(16.dp), Alignment.CenterVertically) {
                    Bone(Modifier.size(40.dp))
                    Column(Modifier.weight(1f), Arrangement.spacedBy(8.dp)) {
                        Bone(Modifier.fillMaxWidth(TITLES[index % TITLES.size]).height(16.dp))
                        Bone(Modifier.fillMaxWidth(DETAILS[index % DETAILS.size]).height(12.dp))
                    }
                }
            }
        }
    }
}

/** Texte à venir : message, énoncé d'un devoir. */
@Composable
fun SkeletonText(modifier: Modifier = Modifier, lines: Int = 6) = Skeleton(modifier.fillMaxWidth()) {
    Column(Modifier.padding(vertical = 8.dp), Arrangement.spacedBy(12.dp)) {
        repeat(lines) { Bone(Modifier.fillMaxWidth(if (it == lines - 1) 0.5f else 1f - (it % 3) * 0.06f).height(14.dp)) }
    }
}

/** Message à venir : objet, expéditeur, texte. */
@Composable
fun SkeletonMessage(modifier: Modifier = Modifier) = Skeleton(modifier.fillMaxWidth()) {
    Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Bone(Modifier.fillMaxWidth(0.75f).height(28.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            Bone(Modifier.size(40.dp))
            Column(Modifier.weight(1f), Arrangement.spacedBy(8.dp)) {
                Bone(Modifier.fillMaxWidth(0.5f).height(16.dp))
                Bone(Modifier.fillMaxWidth(0.35f).height(12.dp))
            }
        }
        SkeletonText(lines = 8)
    }
}

/** Page de notes à venir : moyenne générale, puis matières. */
@Composable
fun SkeletonGrades(modifier: Modifier = Modifier) = Skeleton(modifier.fillMaxWidth()) {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Bone(Modifier.fillMaxWidth().height(184.dp), RoundedCornerShape(32.dp))
        Bone(Modifier.fillMaxWidth().height(48.dp))
        repeat(3) {
            Surface(Modifier.fillMaxWidth(), RoundedCornerShape(24.dp), MaterialTheme.colorScheme.card) {
                Column(Modifier.padding(16.dp), Arrangement.spacedBy(16.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                        Bone(Modifier.size(72.dp, 44.dp), RoundedCornerShape(16.dp))
                        Column(Modifier.weight(1f), Arrangement.spacedBy(8.dp)) {
                            Bone(Modifier.fillMaxWidth(TITLES[it]).height(16.dp))
                            Bone(Modifier.fillMaxWidth(DETAILS[it]).height(12.dp))
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        repeat(4) { Bone(Modifier.size(56.dp, 40.dp), RoundedCornerShape(12.dp)) }
                    }
                }
            }
        }
    }
}
