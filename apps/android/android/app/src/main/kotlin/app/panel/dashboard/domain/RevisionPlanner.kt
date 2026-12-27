package app.panel.dashboard.domain

import app.panel.dashboard.data.model.BusyTime
import app.panel.dashboard.data.model.RevisionAvailability
import app.panel.dashboard.data.model.Slot
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/* Répartition des séances de révision, portée de packages/shared/src/revision-planner.ts (que l'API utilise aussi). */

const val REVISION_WINDOW_DAYS = 14
const val REVISION_DEFAULT_MINUTES = 45
const val REVISION_MIN_MINUTES = 15
const val REVISION_MAX_MINUTES = 180
const val REVISION_MAX_SESSIONS = 6

private const val MINUTE = 60_000L
private const val AFTER_COURSES = 30 * MINUTE
private const val BETWEEN_SESSIONS = 15 * MINUTE

/** Une séance proposée ne commence pas avant ce délai : le temps de lire et de valider. */
private const val LEAD = 15 * MINUTE
private val FREE_DAY_START = LocalTime.of(10, 0)
private val SHORTER_MINUTES = listOf(120, 90, 60, 45, 30, 20, 15)

private class Range(val start: Long, val end: Long)

private fun millis(iso: String) = instantOf(iso).toEpochMilli()

fun defaultSessionCount(daysLeft: Int) = daysLeft.coerceIn(0, 3)

/** Jours visés avant le contrôle : J-7, J-3 et J-1, resserrés s'il est proche, complétés jusqu'à J-14. */
fun revisionTargets(daysLeft: Int, count: Int): List<Int> {
    if (daysLeft < 1 || count < 1) return emptyList()
    val first = min(daysLeft, REVISION_WINDOW_DAYS)
    val base = when {
        daysLeft >= 7 -> listOf(7, 3, 1)
        daysLeft >= 4 -> listOf(daysLeft, (daysLeft + 1) / 2, 1)
        else -> listOf(3, 2, 1).filter { it <= daysLeft }
    }
    val days = base.takeLast(count).toMutableList()
    while (days.size < min(count, first)) {
        var length = first - days[0]
        var day = first
        for (i in 1 until days.size) {
            val gap = days[i - 1] - days[i]
            // À égalité, l'intervalle le plus proche du contrôle.
            if (gap >= max(2, length)) {
                length = gap
                day = (days[i - 1] + days[i]) / 2
            }
        }
        days += day
        days.sortDescending()
    }
    val single = days.size
    var i = 0
    while (days.size < count) days += days[i++ % single]
    return days.sortedDescending()
}

private fun roundUp(value: Long, step: Long) = (value + step - 1) / step * step

private fun firstFit(free: List<Range>, from: Long, length: Long): Long? {
    for (slot in free) {
        for (step in listOf(15 * MINUTE, 5 * MINUTE, MINUTE)) {
            val start = roundUp(max(slot.start, from), step)
            if (start + length <= slot.end) return start
        }
    }
    return null
}

private fun without(free: List<Range>, placed: List<Range>) = placed.fold(free) { slots, session ->
    val start = session.start - BETWEEN_SESSIONS
    val end = session.end + BETWEEN_SESSIONS
    slots.flatMap { slot ->
        if (end <= slot.start || start >= slot.end) {
            listOf(slot)
        } else {
            listOf(Range(slot.start, start), Range(end, slot.end)).filter { it.end > it.start }
        }
    }
}

private class Day(val free: List<Range>, val preferred: List<Long>)

private fun groupByDay(availability: RevisionAvailability): Map<LocalDate, Day> {
    val zone = zoneOf(availability.timezone)
    val lastCourse = availability.busy.filter { it.kind == "course" }
        .groupBy { dayOf(it.start, zone) }
        .mapValues { (_, courses) -> courses.maxOf { millis(it.end) } }
    return availability.slots.groupBy { dayOf(it.start, zone) }.mapValues { (date, slots) ->
        val end = lastCourse[date]
        Day(
            slots.map { Range(millis(it.start), millis(it.end)) },
            if (end != null) {
                listOf(end + AFTER_COURSES, end)
            } else {
                listOf(date.atTime(FREE_DAY_START).atZone(zone).toInstant().toEpochMilli())
            },
        )
    }
}

class RevisionProposal(
    /** Séances ajoutées à celles déjà choisies. */
    val sessions: List<Slot>,
    val wanted: Int,
    /** Séances plus courtes qui tiendraient mieux, quand la place manque. */
    val alternative: Alternative?,
)

data class Alternative(val count: Int, val minutes: Int)

private fun place(
    examDate: LocalDate,
    availability: RevisionAvailability,
    now: Long,
    kept: List<Slot>,
    days: Map<LocalDate, Day>,
    count: Int,
    minutes: Int,
): List<Slot> {
    val zone = zoneOf(availability.timezone)
    val daysLeft = daysBetween(Instant.ofEpochMilli(now).atZone(zone).toLocalDate(), examDate)
    val length = minutes * MINUTE
    val placed = mutableMapOf<Int, List<Range>>()
    val added = mutableListOf<Range>()
    val targets = revisionTargets(daysLeft, count).toMutableList()
    for (slot in kept) {
        val before = daysBetween(dayOf(slot.start, zone), examDate)
        placed[before] = placed[before].orEmpty() + Range(millis(slot.start), millis(slot.end))
        targets.minByOrNull { abs(it - before) }?.let { targets.remove(it) }
    }

    fun tryDay(before: Int): Boolean {
        val day = days[examDate.minusDays(before.toLong())] ?: return false
        val already = placed[before].orEmpty()
        val free = without(day.free, already)
        for (from in day.preferred + 0L) {
            val start = firstFit(free, max(from, now + LEAD), length) ?: continue
            val session = Range(start, start + length)
            placed[before] = already + session
            added += session
            return true
        }
        return false
    }

    fun sessionsOn(day: Int) = placed[day]?.size ?: 0
    // Les jours visés d'abord, puis pour ceux sans place le jour libre le plus proche, d'abord plus tôt.
    val displaced = targets.toList().filter { sessionsOn(it) > 0 || !tryDay(it) }
    for (target in displaced) {
        (1..min(daysLeft, REVISION_WINDOW_DAYS))
            .sortedWith(compareBy<Int>({ sessionsOn(it) }, { abs(it - target) }).thenByDescending { it })
            .any(::tryDay)
    }
    return added.sortedBy { it.start }.map {
        Slot(Instant.ofEpochMilli(it.start).toString(), Instant.ofEpochMilli(it.end).toString())
    }
}

/** Séances proposées avant le contrôle, jamais le jour même ni en dehors des créneaux libres. */
fun proposeRevision(
    examDate: LocalDate,
    availability: RevisionAvailability,
    now: Long,
    count: Int? = null,
    minutes: Int = REVISION_DEFAULT_MINUTES,
    kept: List<Slot> = emptyList(),
): RevisionProposal {
    val today = Instant.ofEpochMilli(now).atZone(zoneOf(availability.timezone)).toLocalDate()
    val daysLeft = daysBetween(today, examDate)
    val wanted = if (daysLeft < 1) 0 else count ?: defaultSessionCount(daysLeft)
    val days = groupByDay(availability)
    fun sessions(length: Int) = place(examDate, availability, now, kept, days, wanted, length)
    val sessions = sessions(minutes)
    var alternative: Alternative? = null
    var best = kept.size + sessions.size
    if (best < wanted) {
        for (shorter in SHORTER_MINUTES) {
            if (shorter >= minutes || best == wanted) continue
            val placed = kept.size + sessions(shorter).size
            if (placed > best) {
                best = placed
                alternative = Alternative(placed, shorter)
            }
        }
    }
    return RevisionProposal(sessions, wanted, alternative)
}

/** Motif de refus d'une séance, ou `null` si elle convient. */
fun revisionSessionProblem(
    session: Slot,
    examDate: LocalDate,
    zone: ZoneId,
    busy: List<BusyTime>,
    others: List<Slot>,
    now: Long,
): String? {
    val start = millis(session.start)
    val end = millis(session.end)
    if (start < now) return "Cette heure est déjà passée."
    val day = dayOf(session.start, zone)
    if (day >= examDate) return "Choisissez un jour avant le contrôle."
    if (Instant.ofEpochMilli(end - 1).atZone(zone).toLocalDate() != day) {
        return "La séance doit finir avant minuit."
    }
    if (others.any { millis(it.start) < end && millis(it.end) > start }) {
        return "Une autre séance du plan est à cette heure."
    }
    val taken = busy.find { millis(it.start) < end && millis(it.end) > start } ?: return null
    return if (taken.kind == "course") {
        "Vous avez cours à cette heure : ${taken.label}."
    } else {
        "Déjà pris dans votre agenda : ${taken.label}."
    }
}
