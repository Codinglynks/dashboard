package app.panel.dashboard.domain

import app.panel.dashboard.data.model.CalendarEvent
import app.panel.dashboard.data.model.Course
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Test

class CourseDuplicatesTest {
    private fun course(start: String, end: String, cancelled: Boolean = false) =
        Course(start_date = "2030-01-08 $start", end_date = "2030-01-08 $end", isAnnule = cancelled)

    // Hiver : 08:00 à Paris = 07:00 UTC.
    private fun event(id: String, start: String, end: String, taskId: String? = null) =
        CalendarEvent(id, id, "2030-01-08T$start:00.000Z", "2030-01-08T$end:00.000Z", taskId = taskId)

    private fun hidden(events: List<CalendarEvent>, courses: List<Course>, cancelled: List<CalendarEvent> = emptyList()) =
        courseDuplicates(events, courses, cancelled, ZoneId.of("Europe/Paris"))

    @Test
    fun `an event at the exact hours of a course is hidden`() =
        assertEquals(setOf("copie"), hidden(listOf(event("copie", "07:00", "08:00")), listOf(course("08:00", "09:00"))))

    @Test
    fun `an event with other hours is kept`() {
        val events = listOf(event("court", "07:00", "07:55"), event("long", "07:00", "09:00"))
        assertEquals(emptySet<String>(), hidden(events, listOf(course("08:00", "09:00"), course("09:00", "10:00"))))
    }

    @Test
    fun `a planned task and an all day event are kept`() {
        val day = CalendarEvent("jour", "jour", "2030-01-08", "2030-01-09", allDay = true)
        val events = listOf(event("tache", "07:00", "08:00", taskId = "t1"), day)
        assertEquals(emptySet<String>(), hidden(events, listOf(course("08:00", "09:00"))))
    }

    @Test
    fun `a cancelled course only hides its own copy`() {
        val copy = event("copie", "07:00", "08:00")
        val events = listOf(copy, event("dentiste", "07:00", "08:00"))
        assertEquals(setOf("copie"), hidden(events, listOf(course("08:00", "09:00", cancelled = true)), listOf(copy)))
    }
}
