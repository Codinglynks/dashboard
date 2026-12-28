package app.panel.dashboard.domain

import app.panel.dashboard.data.model.Slot
import java.time.Instant
import java.time.LocalTime
import java.time.ZoneId

/* Heure de début dans un créneau libre (« Planifier »), portée de panel/tasks/plan-time.ts. */

private const val MIN_LEAD_MS = 5 * 60_000L

class StartBounds(val min: LocalTime, val max: LocalTime)

private fun timeOf(millis: Long, zone: ZoneId) = Instant.ofEpochMilli(millis).atZone(zone).toLocalTime()

/** Bornes de l'heure de début possible : début du créneau (pas dans le passé) → fin − durée. */
fun startBounds(slot: Slot, zone: ZoneId, minutes: Int, now: Long): StartBounds? {
    val earliest = maxOf(instantOf(slot.start).toEpochMilli(), now + MIN_LEAD_MS)
    val latest = instantOf(slot.end).toEpochMilli() - minutes * 60_000L
    if (latest < earliest) return null
    val rounded = (earliest + 59_999) / 60_000 * 60_000
    return StartBounds(timeOf(rounded, zone), timeOf(latest / 60_000 * 60_000, zone))
}

sealed interface StartTime {
    data class At(val instant: Instant) : StartTime
    data class Refused(val reason: String) : StartTime
}

fun startInSlot(slot: Slot, zone: ZoneId, wanted: LocalTime, minutes: Int, now: Long): StartTime {
    val bounds = startBounds(slot, zone, minutes, now)
        ?: return StartTime.Refused("Ce créneau est trop court pour la durée choisie.")
    val start = instantOf(slot.start).atZone(zone).toLocalDate().atTime(wanted).atZone(zone).toInstant()
    if (start < instantOf(slot.start) || start.plusSeconds(minutes * 60L) > instantOf(slot.end)) {
        return StartTime.Refused("Choisissez une heure de début entre ${fmtTime(bounds.min)} et ${fmtTime(bounds.max)}.")
    }
    if (start.toEpochMilli() < now + MIN_LEAD_MS) return StartTime.Refused("Cette heure est déjà passée.")
    return StartTime.At(start)
}
