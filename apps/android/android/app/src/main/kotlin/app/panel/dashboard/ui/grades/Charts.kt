package app.panel.dashboard.ui.grades

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.input.pointer.changedToUp
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.panel.dashboard.domain.HistoryPoint
import app.panel.dashboard.domain.Period
import app.panel.dashboard.domain.fmtAverage
import app.panel.dashboard.domain.fmtDate
import app.panel.dashboard.domain.fmtDayShort
import app.panel.dashboard.domain.fmtGrade
import app.panel.dashboard.domain.subjectTitle
import app.panel.dashboard.ui.components.rememberArrival
import app.panel.dashboard.ui.theme.card
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

private const val DRAW_MILLIS = 700

/* « Vous » porte la couleur d'accent ; la classe, simple repère, reste neutre. */

@Composable
private fun ownColor() = MaterialTheme.colorScheme.primary

@Composable
private fun classColor() = MaterialTheme.colorScheme.outline

@Composable
private fun ChartCard(title: String, content: @Composable () -> Unit) =
    Surface(Modifier.fillMaxWidth(), RoundedCornerShape(24.dp), MaterialTheme.colorScheme.card) {
        Column(Modifier.padding(16.dp), Arrangement.spacedBy(12.dp)) {
            Text(title, style = MaterialTheme.typography.titleMediumEmphasized)
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                Legend(ownColor(), "Vous")
                Legend(classColor(), "Classe")
            }
            content()
        }
    }

@Composable
private fun Legend(color: Color, label: String) = Row(
    horizontalArrangement = Arrangement.spacedBy(6.dp),
    verticalAlignment = Alignment.CenterVertically,
) {
    Box(Modifier.size(10.dp).background(color, CircleShape))
    Text(label, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

/** Évolution de la moyenne générale. Toucher ou glisser sur la courbe donne les valeurs du jour. */
@Composable
fun AverageHistoryChart(history: List<HistoryPoint>) {
    val points = history.filter { it.date != null && it.average != null }
    if (points.size < 2) return
    var picked by remember(points) { mutableStateOf<Int?>(null) }
    val shown = points[picked ?: points.lastIndex]
    val colors = MaterialTheme.colorScheme
    val own = ownColor()
    val group = classColor()
    val measurer = rememberTextMeasurer()
    val label = MaterialTheme.typography.labelSmall.copy(color = colors.onSurfaceVariant)
    val values = points.flatMap { listOfNotNull(it.average, it.classAverage) }
    val low = max(0.0, floor(values.min()) - 1)
    val high = min(20.0, ceil(values.max()) + 1)
    val first = points.first().date!!.toEpochDay()
    // Les courbes se tracent de gauche à droite, une fois.
    val drawn = rememberArrival(DRAW_MILLIS)
    val span = max(1L, points.last().date!!.toEpochDay() - first)
    ChartCard("Moyenne générale") {
        Text(
            "${fmtDate(shown.date!!)} : ${fmtAverage(shown.average)}" + shown.classAverage?.let { " (classe : ${fmtGrade(it)})" }.orEmpty(),
            style = MaterialTheme.typography.bodyMedium,
        )
        Canvas(
            Modifier.fillMaxWidth().height(200.dp)
                .semantics {
                    contentDescription = "Moyenne générale, de ${fmtAverage(points.first().average)} à ${fmtAverage(points.last().average)}"
                }
                .pointerInput(points) {
                    val left = 32.dp.toPx()
                    val right = 8.dp.toPx()
                    fun pick(x: Float) {
                        val day = first + (x - left) / (size.width - left - right) * span
                        picked = points.indices.minBy { abs(points[it].date!!.toEpochDay() - day) }
                    }
                    awaitEachGesture {
                        pick(awaitFirstDown().position.x)
                        while (true) {
                            val change = awaitPointerEvent().changes.first()
                            if (change.changedToUp() || !change.pressed) break
                            // Glissement horizontal seulement : la page doit pouvoir défiler.
                            if (abs(change.position.x - change.previousPosition.x) > abs(change.position.y - change.previousPosition.y)) {
                                change.consume()
                            }
                            pick(change.position.x)
                        }
                    }
                },
        ) {
            val left = 32.dp.toPx()
            val right = size.width - 8.dp.toPx()
            val bottom = size.height - 20.dp.toPx()
            val top = 8.dp.toPx()
            fun x(point: HistoryPoint) = left + (right - left) * (point.date!!.toEpochDay() - first) / span
            fun y(value: Double) = (bottom - (bottom - top) * (value - low) / (high - low)).toFloat()
            val step = if (high - low > 8) 4 else if (high - low > 4) 2 else 1
            for (tick in low.toInt()..high.toInt() step step) {
                val line = y(tick.toDouble())
                drawLine(colors.outlineVariant, Offset(left, line), Offset(right, line), 1.dp.toPx())
                val text = measurer.measure(tick.toString(), label)
                drawText(text, topLeft = Offset(left - 8.dp.toPx() - text.size.width, line - text.size.height / 2f))
            }
            val start = measurer.measure(fmtDayShort(points.first().date!!), label)
            val end = measurer.measure(fmtDayShort(points.last().date!!), label)
            drawText(start, topLeft = Offset(left, size.height - start.size.height))
            drawText(end, topLeft = Offset(right - end.size.width, size.height - end.size.height))
            fun line(color: Color, value: (HistoryPoint) -> Double?) {
                val path = Path()
                points.filter { value(it) != null }.forEachIndexed { index, point ->
                    if (index == 0) path.moveTo(x(point), y(value(point)!!)) else path.lineTo(x(point), y(value(point)!!))
                }
                drawPath(path, color, style = Stroke(2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
            }
            val edge = 8.dp.toPx()
            clipRect(left - edge, 0f, left - edge + (right - left + 2 * edge) * drawn(), size.height) {
                line(group) { it.classAverage }
                line(own) { it.average }
            }
            if (picked != null) drawLine(colors.outline, Offset(x(shown), top), Offset(x(shown), bottom), 1.dp.toPx())
            fun dot(color: Color, value: Double?) {
                if (value == null) return
                // Le point apparaît quand la courbe l'atteint.
                val grown = ((drawn() - 0.8f) / 0.2f).coerceIn(0f, 1f)
                drawCircle(colors.card, 7.dp.toPx() * grown, Offset(x(shown), y(value)))
                drawCircle(color, 5.dp.toPx() * grown, Offset(x(shown), y(value)))
            }
            dot(group, shown.classAverage)
            dot(own, shown.average)
        }
    }
}

/** Moyennes par matière : votre barre, et un repère pour celle de la classe. */
@Composable
fun SubjectAveragesChart(period: Period) {
    val subjects = period.subjects.values.filter { !it.isCategory && it.average != null }
    if (subjects.isEmpty()) return
    val own = ownColor()
    val track = MaterialTheme.colorScheme.surfaceContainerHighest
    val group = MaterialTheme.colorScheme.onSurfaceVariant
    val surface = MaterialTheme.colorScheme.card
    ChartCard("Moyennes par matière") {
        subjects.forEachIndexed { index, subject ->
            val average = subject.average!!
            val grown = rememberArrival(DRAW_MILLIS, index.coerceAtMost(8) * 40)
            val reached by animateFloatAsState((average / 20).toFloat(), label = "moyenne")
            Column(
                Modifier.fillMaxWidth().heightIn(min = 40.dp).semantics(mergeDescendants = true) { },
                Arrangement.spacedBy(6.dp),
            ) {
                Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp), Alignment.Bottom) {
                    Text(
                        subjectTitle(subject.name),
                        Modifier.weight(1f),
                        style = MaterialTheme.typography.bodyMedium,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    subject.classAverage?.let {
                        Text("classe ${fmtGrade(it)}", style = MaterialTheme.typography.labelMedium, color = group)
                    }
                    Text(fmtGrade(average), style = MaterialTheme.typography.labelLargeEmphasized)
                }
                Canvas(Modifier.fillMaxWidth().height(12.dp)) {
                    val radius = CornerRadius(4.dp.toPx())
                    val thickness = 8.dp.toPx()
                    val top = (size.height - thickness) / 2
                    drawRoundRect(track, Offset(0f, top), Size(size.width, thickness), radius)
                    drawRoundRect(own, Offset(0f, top), Size(size.width * reached * grown(), thickness), radius)
                    subject.classAverage?.let {
                        val x = (size.width * (it / 20).toFloat()).roundToInt().toFloat()
                        drawLine(surface, Offset(x, 0f), Offset(x, size.height), 6.dp.toPx())
                        drawLine(group, Offset(x, 0f), Offset(x, size.height), 2.dp.toPx())
                    }
                }
            }
        }
    }
}

