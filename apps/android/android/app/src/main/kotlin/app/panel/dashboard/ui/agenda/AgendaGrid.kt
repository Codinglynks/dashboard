package app.panel.dashboard.ui.agenda

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.intl.LocaleList
import androidx.compose.ui.text.style.Hyphens
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.panel.dashboard.domain.Lane
import app.panel.dashboard.domain.PanelClock
import app.panel.dashboard.domain.Span
import app.panel.dashboard.domain.fmtDayLong
import app.panel.dashboard.domain.fmtTime
import app.panel.dashboard.domain.lanes
import app.panel.dashboard.domain.subjectTitle
import app.panel.dashboard.ui.components.Appear
import app.panel.dashboard.ui.components.Bone
import app.panel.dashboard.ui.components.Skeleton
import app.panel.dashboard.ui.theme.ColorPair
import app.panel.dashboard.ui.theme.card
import app.panel.dashboard.ui.theme.subjectColors
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlinx.coroutines.delay

val HourHeight = 64.dp
val AxisWidth = 48.dp
val DayHeaderHeight = 72.dp

private const val DAY_MINUTES = 24 * 60

/** Hauteur minimale d'un bloc très court, pour rester lisible et facile à toucher. */
private const val MIN_BLOCK_MINUTES = 24
private val WEEKDAY = DateTimeFormatter.ofPattern("EEE", Locale.FRENCH)

@Composable
fun DayHeader(date: LocalDate, isToday: Boolean, modifier: Modifier = Modifier) = Column(
    modifier.height(DayHeaderHeight).clearAndSetSemantics {
        contentDescription = fmtDayLong(date) + if (isToday) ", aujourd’hui" else ""
    },
    Arrangement.Center,
    Alignment.CenterHorizontally,
) {
    val colors = MaterialTheme.colorScheme
    Text(
        WEEKDAY.format(date),
        style = MaterialTheme.typography.labelMedium,
        color = if (isToday) colors.primary else colors.onSurfaceVariant,
    )
    Box(
        Modifier.size(36.dp).clip(CircleShape).background(if (isToday) colors.primary else Color.Transparent),
        Alignment.Center,
    ) {
        Text(
            date.dayOfMonth.toString(),
            style = MaterialTheme.typography.titleMediumEmphasized,
            color = if (isToday) colors.onPrimary else colors.onSurface,
        )
    }
}

/** Heures, à gauche : elles défilent avec la grille mais restent en place quand on change de jour. */
@Composable
fun HourAxis(scroll: ScrollState, padding: PaddingValues) = Column(
    Modifier.width(AxisWidth).fillMaxHeight().verticalScroll(scroll).padding(padding).clearAndSetSemantics { },
) {
    Box(Modifier.height(HourHeight * 24)) {
        for (hour in 1..23) {
            Text(
                "$hour h",
                Modifier.fillMaxWidth().offset(y = HourHeight * hour - 8.dp).padding(end = 8.dp),
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.End,
            )
        }
    }
}

@Composable
fun DayColumns(
    days: List<LocalDate>,
    blocks: List<AgendaBlock>,
    /** Première lecture : des silhouettes de cours tiennent la place. */
    awaited: Boolean,
    zone: ZoneId,
    scroll: ScrollState,
    padding: PaddingValues,
    onSelect: (AgendaBlock) -> Unit,
) {
    val line = MaterialTheme.colorScheme.outlineVariant
    val now by produceState(PanelClock.now()) {
        while (true) {
            delay(30_000)
            value = PanelClock.now()
        }
    }
    val here = now.atZone(zone)
    Row(
        Modifier
            .fillMaxWidth()
            .verticalScroll(scroll)
            .padding(padding)
            .height(HourHeight * 24)
            .drawBehind {
                for (hour in 1..23) {
                    val y = (HourHeight * hour).toPx()
                    drawLine(line, Offset(0f, y), Offset(size.width, y), 1.dp.toPx())
                }
                for (day in 0 until days.size) {
                    val x = size.width * day / days.size
                    drawLine(line, Offset(x, 0f), Offset(x, size.height), 1.dp.toPx())
                }
            },
    ) {
        days.forEach { day ->
            DayColumn(
                day,
                blocks,
                awaited,
                now = here.toLocalTime().takeIf { here.toLocalDate() == day },
                dense = days.size > 1,
                onSelect,
                Modifier.weight(1f),
            )
        }
    }
}

private class PlacedBlock(val block: AgendaBlock, val span: Span, val lane: Lane)

private fun minutesOn(day: LocalDate, time: LocalDateTime) = when {
    time.toLocalDate() < day -> 0
    time.toLocalDate() > day -> DAY_MINUTES
    else -> time.hour * 60 + time.minute
}

private fun place(day: LocalDate, blocks: List<AgendaBlock>): List<PlacedBlock> {
    val here = blocks.mapNotNull { block ->
        val start = minutesOn(day, block.start)
        val end = minutesOn(day, block.end)
        if (end <= start) null else block to Span(start, maxOf(end, start + MIN_BLOCK_MINUTES))
    }
    // Un créneau libre est un fond : il ne pousse pas les autres blocs.
    val (slots, others) = here.partition { it.first.kind == BlockKind.SLOT }
    val placed = lanes(others.map { it.second })
    return slots.map { PlacedBlock(it.first, it.second, Lane(0, 1)) } +
        others.mapIndexed { index, (block, span) -> PlacedBlock(block, span, placed[index]) }
}

/** Matinée et après-midi vraisemblables, en minutes ; elles changent d'un jour à l'autre. */
private val LIKELY_DAYS = listOf(
    listOf(480 to 600, 615 to 735, 810 to 930),
    listOf(480 to 540, 555 to 720, 840 to 960),
    listOf(540 to 660, 675 to 735, 810 to 870, 885 to 1005),
)

@Composable
private fun SkeletonDay(day: LocalDate) = Skeleton(Modifier.fillMaxSize()) {
    Box {
        LIKELY_DAYS[day.dayOfWeek.ordinal % LIKELY_DAYS.size].forEach { (start, end) ->
            Bone(
                Modifier.padding(horizontal = 2.dp).offset(y = HourHeight * (start / 60f) + 1.dp).fillMaxWidth()
                    .height(HourHeight * ((end - start) / 60f) - 2.dp),
                RoundedCornerShape(12.dp),
            )
        }
    }
}

@Composable
private fun DayColumn(
    day: LocalDate,
    blocks: List<AgendaBlock>,
    awaited: Boolean,
    now: LocalTime?,
    dense: Boolean,
    onSelect: (AgendaBlock) -> Unit,
    modifier: Modifier = Modifier,
) = BoxWithConstraints(modifier.fillMaxHeight()) {
    val placed = remember(day, blocks) { place(day, blocks) }
    AnimatedVisibility(awaited && day.dayOfWeek < DayOfWeek.SATURDAY, enter = EnterTransition.None, exit = fadeOut(), label = "attente") {
        SkeletonDay(day)
    }
    placed.forEachIndexed { index, item ->
        val width = (maxWidth - 3.dp) / item.lane.count
        key(item.block.key) {
            Appear(
                Modifier
                    .offset(2.dp + width * item.lane.index, HourHeight * (item.span.start / 60f) + 1.dp)
                    .size(width - 1.dp, HourHeight * ((item.span.end - item.span.start) / 60f) - 2.dp),
                index,
                rise = 12.dp,
            ) {
                Block(
                    item.block,
                    compact = dense && width < 72.dp,
                    narrow = width < 160.dp,
                    short = item.span.end - item.span.start < 40,
                    onClick = { onSelect(item.block) },
                )
            }
        }
    }
    if (now != null) {
        val color = MaterialTheme.colorScheme.error
        val radius = with(LocalDensity.current) { 5.dp.toPx() }
        Box(
            Modifier.fillMaxWidth().offset(y = HourHeight * ((now.hour * 60 + now.minute) / 60f)).height(0.dp).drawBehind {
                drawLine(color, Offset.Zero, Offset(size.width, 0f), 2.dp.toPx())
                drawCircle(color, radius, Offset(radius, 0f))
            },
        )
    }
}

@Composable
fun blockColors(block: AgendaBlock): ColorPair {
    val colors = MaterialTheme.colorScheme
    return when {
        block.course?.isAnnule == true -> ColorPair(colors.errorContainer, colors.onErrorContainer)
        block.kind == BlockKind.COURSE -> subjectColors(block.title)
        block.kind == BlockKind.EVENT -> ColorPair(colors.secondaryContainer, colors.onSecondaryContainer)
        block.kind == BlockKind.TASK -> ColorPair(colors.primaryContainer, colors.onPrimaryContainer)
        block.kind == BlockKind.TRAVEL -> ColorPair(colors.surfaceContainerHighest, colors.onSurfaceVariant)
        else -> ColorPair(colors.card, colors.primary)
    }
}

@Composable
private fun Block(block: AgendaBlock, compact: Boolean, narrow: Boolean, short: Boolean, onClick: () -> Unit) {
    val pair = blockColors(block)
    val course = block.course
    val title = if (course != null) subjectTitle(block.title) else block.title
    val hours = "${fmtTime(block.start.toLocalTime())} – ${fmtTime(block.end.toLocalTime())}"
    val state = when {
        course?.isAnnule == true -> "Annulé"
        course?.isModifie == true -> "Modifié"
        else -> null
    }
    val details = listOfNotNull(state, course?.salle?.ifBlank { null } ?: block.event?.location, hours.takeIf { !narrow })
    Surface(
        onClick = onClick,
        modifier = Modifier.semantics {
            contentDescription = listOfNotNull(title, block.kind.label, state, hours, course?.salle?.ifBlank { null }).joinToString(", ")
        },
        shape = RoundedCornerShape(if (short) 8.dp else 12.dp),
        color = pair.container,
        contentColor = pair.content,
        border = if (block.kind == BlockKind.SLOT) BorderStroke(1.dp, MaterialTheme.colorScheme.primary) else null,
    ) {
        Column(
            Modifier.clearAndSetSemantics { }.padding(horizontal = if (compact) 4.dp else 8.dp, vertical = if (short) 2.dp else 6.dp),
        ) {
            Text(
                title,
                style = when {
                    compact -> MaterialTheme.typography.labelSmallEmphasized
                    narrow -> MaterialTheme.typography.labelMediumEmphasized
                    else -> MaterialTheme.typography.labelLargeEmphasized
                }.copy(
                    // Césures françaises, même sur un téléphone réglé dans une autre langue.
                    localeList = LocaleList("fr"),
                    hyphens = Hyphens.Auto,
                    lineBreak = LineBreak.Paragraph,
                ),
                textDecoration = if (course?.isAnnule == true) TextDecoration.LineThrough else null,
                maxLines = if (short) 1 else 2,
                overflow = TextOverflow.Ellipsis,
            )
            if (!short && details.isNotEmpty()) {
                Text(
                    details.joinToString(if (compact) "\n" else " · "),
                    style = MaterialTheme.typography.labelSmall,
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}
