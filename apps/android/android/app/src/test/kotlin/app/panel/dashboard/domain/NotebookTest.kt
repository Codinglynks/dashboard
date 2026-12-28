package app.panel.dashboard.domain

import app.panel.dashboard.data.model.Priority
import app.panel.dashboard.data.model.RevisionRemoval
import app.panel.dashboard.data.model.Task
import app.panel.dashboard.data.model.TaskStatus
import java.time.LocalDate
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NotebookTest {
    private val today = LocalDate.parse("2027-01-04")
    private val day = LocalDate.parse("2027-01-06")

    private fun homework(id: Long, isHomework: Boolean = true) =
        HomeworkItem(id, "1201:$id", day, "MATHS", "MATHS", isHomework = isHomework)

    private fun merge(tasks: List<Task>, homework: List<HomeworkItem> = listOf(homework(1), homework(2))) =
        mergeNotebook(mapOf(day to homework), tasks, DEFAULT_ZONE, today)

    @Test
    fun `une tache liee suit son devoir, les autres finissent la journee par priorite`() {
        val merged = merge(
            listOf(
                Task("low", "Basse", dueAt = "2027-01-06T10:00:00Z", priority = Priority.LOW),
                Task("urgent", "Urgente", dueAt = "2027-01-06T10:00:00Z", priority = Priority.URGENT),
                Task("linked", "Liée", linkedRef = "1201:1", linkedDate = "2027-01-06"),
            ),
        )
        assertEquals(listOf("h1", "tlinked", "h2", "turgent", "tlow"), merged.getValue(day).map { it.key })
    }

    @Test
    fun `les taches derivees d un devoir ne s affichent pas`() {
        val derived = Task("d", "Planifié", source = "ecoledirecte", sourceRef = "1201:1", dueAt = "2027-01-06T10:00:00Z")
        val imported = Task("i", "Importée", sourceRef = "1201:2", dueAt = "2027-01-06T10:00:00Z")
        assertEquals(listOf("h1", "h2"), merge(listOf(derived, imported)).getValue(day).map { it.key })
    }

    @Test
    fun `jour d une tache`() {
        fun date(task: Task) = notebookDate(task, DEFAULT_ZONE, today)
        assertEquals(today, date(Task("a", "Sans échéance")))
        // 23 h 30 UTC : le lendemain à Paris.
        assertEquals(LocalDate.parse("2027-01-10"), date(Task("b", "", dueAt = "2027-01-09T23:30:00Z")))
        val done = Task("c", "", status = TaskStatus.DONE, completedAt = "2027-01-02T10:00:00Z")
        assertEquals(LocalDate.parse("2027-01-02"), date(done))
        val session = Task("d", "", planId = "p", scheduledStart = "2027-01-05T16:30:00Z", linkedRef = "1201:1", linkedDate = "2027-01-12")
        assertEquals(LocalDate.parse("2027-01-05"), date(session))
    }

    @Test
    fun `ce que Google Agenda n a pas recu`() {
        val session = Task("s", "", planId = "p", calendarState = "synced")
        assertNull(calendarGaps("1201:1", listOf(session), emptyList()))
        val gaps = calendarGaps(
            "1201:1",
            listOf(session.copy(calendarState = "pending"), session.copy(calendarState = "pending", calendarEventId = "e")),
            listOf(RevisionRemoval("x", "1201:1", "2027-01-05T16:30:00Z"), RevisionRemoval("y", "1201:9", "2027-01-05T16:30:00Z")),
        )!!
        assertEquals(listOf(1, 1, 1), listOf(gaps.missing, gaps.outdated, gaps.removals))
    }

    @Test
    fun `contenus de l ecole`() {
        val html = "<p>Exercice <b>12</b></p><script>alert(1)</script>"
        val encoded = java.util.Base64.getEncoder().encodeToString(html.toByteArray())
        assertEquals("<p>Exercice <b>12</b></p>", decodeSchoolHtml(encoded))
        assertEquals("Sciences Vie & Terre", subjectTitle("SCIENCES VIE & TERRE"))
        assertEquals("EPS", subjectTitle("EPS"))
        assertTrue(sameCourse("", "HISTOIRE-GEOGRAPHIE", "", "Histoire-Géographie EMC"))
    }
}
