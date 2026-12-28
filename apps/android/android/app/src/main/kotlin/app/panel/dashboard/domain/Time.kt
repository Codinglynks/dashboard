package app.panel.dashboard.domain

import java.time.DateTimeException
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException
import java.time.temporal.ChronoUnit
import java.util.Locale

/** Heure courante de l'application ; les tests la fixent. */
object PanelClock {
    @Volatile
    var source: () -> Instant = Instant::now

    fun now(): Instant = source()

    fun millis() = now().toEpochMilli()

    fun today(zone: ZoneId): LocalDate = now().atZone(zone).toLocalDate()
}

val DEFAULT_ZONE: ZoneId = ZoneId.of("Europe/Paris")

fun zoneOf(name: String?): ZoneId = try {
    if (name.isNullOrBlank()) DEFAULT_ZONE else ZoneId.of(name)
} catch (_: DateTimeException) {
    DEFAULT_ZONE
}

fun instantOf(iso: String): Instant = try {
    Instant.parse(iso)
} catch (_: DateTimeParseException) {
    DateTimeFormatter.ISO_OFFSET_DATE_TIME.parse(iso, Instant::from)
}

fun dateOf(value: String): LocalDate? = try {
    LocalDate.parse(value.take(10))
} catch (_: DateTimeParseException) {
    null
}

fun dayOf(iso: String, zone: ZoneId): LocalDate = instantOf(iso).atZone(zone).toLocalDate()

fun isoOf(date: LocalDate, time: LocalTime, zone: ZoneId): String = ZonedDateTime.of(date, time, zone).toInstant().toString()

fun mondayOf(date: LocalDate): LocalDate = date.minusDays((date.dayOfWeek.value - 1).toLong())

fun daysBetween(from: LocalDate, to: LocalDate) = ChronoUnit.DAYS.between(from, to).toInt()

fun durationMinutes(start: String, end: String): Int =
    Math.round((instantOf(end).toEpochMilli() - instantOf(start).toEpochMilli()) / 60_000.0).toInt()

// --- Textes, comme apps/web/src/format.ts ---

private fun pattern(value: String) = DateTimeFormatter.ofPattern(value, Locale.FRENCH)

private val TIME = pattern("HH:mm")
private val DAY_SHORT = pattern("EEE d MMM")
private val DAY_LONG = pattern("EEEE d MMMM")
private val DATE_LONG = pattern("d MMMM yyyy")
private val DATE_TIME = pattern("EEE d MMM, HH:mm")

fun fmtTime(iso: String, zone: ZoneId): String = TIME.format(instantOf(iso).atZone(zone))

fun fmtTime(time: LocalTime): String = TIME.format(time)

fun fmtDayShort(date: LocalDate): String = DAY_SHORT.format(date)

fun fmtDayShort(iso: String, zone: ZoneId): String = DAY_SHORT.format(instantOf(iso).atZone(zone))

fun fmtDayLong(date: LocalDate): String = DAY_LONG.format(date)

fun fmtDate(date: LocalDate): String = DATE_LONG.format(date)

fun fmtDate(iso: String, zone: ZoneId): String = DATE_LONG.format(instantOf(iso).atZone(zone))

fun fmtDateTime(iso: String, zone: ZoneId): String = DATE_TIME.format(instantOf(iso).atZone(zone))

/** Date « AAAA-MM-JJ HH:MM:SS » des messages École Directe, à l'heure de l'établissement. */
fun fmtSchoolDateTime(value: String): String {
    val date = dateOf(value) ?: return value
    val time = value.drop(11).take(5)
    return if (time.length == 5) "${fmtDayShort(date)}, $time" else fmtDayShort(date)
}

fun fmtDuration(minutes: Int): String {
    if (minutes < 60) return "$minutes min"
    val rest = minutes % 60
    return if (rest == 0) "${minutes / 60} h" else "${minutes / 60} h ${rest.toString().padStart(2, '0')}"
}

fun capitalized(text: String) = text.replaceFirstChar { it.titlecase(Locale.FRENCH) }

class Due(val label: String, val overdue: Boolean, val soon: Boolean)

fun relativeDue(date: LocalDate, zone: ZoneId): Due {
    val today = PanelClock.today(zone)
    return when {
        date < today -> Due("En retard (${fmtDayShort(date)})", overdue = true, soon = true)
        date == today -> Due("Aujourd’hui", overdue = false, soon = true)
        date == today.plusDays(1) -> Due("Demain", overdue = false, soon = false)
        else -> Due(fmtDayShort(date), overdue = false, soon = false)
    }
}

fun relativeDue(iso: String?, zone: ZoneId): Due? = iso?.let { relativeDue(dayOf(it, zone), zone) }

/** « aujourd’hui », « demain » ou le jour, au milieu d'une phrase ou en titre. */
fun relativeDay(date: LocalDate, zone: ZoneId): String = when (daysBetween(PanelClock.today(zone), date)) {
    -1 -> "Hier"
    0 -> "Aujourd’hui"
    1 -> "Demain"
    else -> capitalized(fmtDayLong(date))
}

/** Échéance « fin de journée » d'un jour choisi. */
fun dueOn(date: LocalDate, zone: ZoneId): String = isoOf(date, LocalTime.of(23, 59), zone)

/** Jour d'un sélecteur de date Material (minuit UTC). */
fun pickerMillis(date: LocalDate): Long = date.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()

fun pickerDate(millis: Long): LocalDate = Instant.ofEpochMilli(millis).atZone(ZoneOffset.UTC).toLocalDate()
