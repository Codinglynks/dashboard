package app.panel.dashboard.domain

import app.panel.dashboard.data.model.CalendarEvent
import app.panel.dashboard.data.model.Course
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeParseException

/* Cours recopiés dans Google Agenda, porté de course-duplicates.ts. */

/** Heure d'un cours : « AAAA-MM-JJ HH:MM », à l'heure de l'établissement. */
fun courseTime(value: String): LocalDateTime? = try {
    LocalDateTime.of(LocalDate.parse(value.take(10)), LocalTime.parse(value.drop(11).take(5)))
} catch (_: DateTimeParseException) {
    null
}

/**
 * Événements qui ont exactement les heures d'un cours. Une tâche planifiée par Panel n'est jamais un cours. Un cours
 * annulé libère son heure : seul l'événement reconnu comme ce cours ([cancelled]) est un doublon.
 */
fun courseDuplicates(
    events: List<CalendarEvent>,
    courses: List<Course>,
    cancelled: List<CalendarEvent>,
    zone: ZoneId,
): Set<String> {
    fun local(iso: String) = instantOf(iso).atZone(zone).toLocalDateTime()

    val hours = courses.filterNot { it.isAnnule }.map { courseTime(it.start_date) to courseTime(it.end_date) }.toSet()
    val copies = cancelled.map { it.id }.toSet()
    return events
        .filter { !it.allDay && it.taskId == null }
        .filter { it.id in copies || (local(it.start) to local(it.end)) in hours }
        .map { it.id }
        .toSet()
}
