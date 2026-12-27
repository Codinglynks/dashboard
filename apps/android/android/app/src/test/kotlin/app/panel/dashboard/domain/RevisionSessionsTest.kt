package app.panel.dashboard.domain

import app.panel.dashboard.data.model.BusyTime
import app.panel.dashboard.data.model.RevisionAvailability
import app.panel.dashboard.data.model.Slot
import app.panel.dashboard.data.model.Task
import app.panel.dashboard.data.model.TaskStatus
import java.time.LocalDate
import java.time.LocalTime
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RevisionSessionsTest {
    private val exam = LocalDate.parse("2027-01-12")
    private val now = instantOf("2027-01-04T06:00:00Z").toEpochMilli()
    private val availability = RevisionAvailability(
        "Europe/Paris",
        slots = (4..11).map { "2027-01-%02d".format(it) }.map { Slot("${it}T16:00:00Z", "${it}T20:00:00Z") },
        busy = listOf(BusyTime("2027-01-05T08:00:00Z", "2027-01-05T09:00:00Z", "course", "FRANCAIS")),
    )

    private fun task(id: String, start: String, status: TaskStatus = TaskStatus.TODO) = Task(
        id, "Réviser", status = status, planId = "p", description = "Objectif $id",
        scheduledStart = start, scheduledEnd = instantOf(start).plusSeconds(2700).toString(),
    )

    @Test
    fun `une seance reglee a la main ne bouge pas`() {
        val first = arrange(emptyList(), exam, availability, now)
        assertEquals(3, first.rows.size)
        val moved = first.rows[0].copy(time = LocalTime.of(20, 0), kept = true)
        val more = arrange(first.rows.map { if (it.key == moved.key) moved else it }, exam, availability, now, count = 5)
        assertEquals(5, more.rows.size)
        assertTrue(more.rows.any { it.key == moved.key && it.time == LocalTime.of(20, 0) })
    }

    @Test
    fun `controle deplace - les seances faites restent, les autres gardent leur identite`() {
        val rows = rowsOfPlan(
            listOf(task("b", "2027-01-09T16:00:00Z"), task("a", "2027-01-05T16:00:00Z", TaskStatus.DONE)),
            DEFAULT_ZONE,
        )
        assertEquals(listOf("a", "b"), rows.map { it.key })
        val adapted = adapt(rows, LocalDate.parse("2027-01-08"), availability, now)
        val open = adapted.rows.single { !it.isDone }
        assertEquals("b", open.key)
        assertEquals("Objectif b", open.objective)
        assertTrue(open.date < LocalDate.parse("2027-01-08"))
    }

    @Test
    fun `motifs de refus`() {
        val row = SessionRow("k", date = LocalDate.parse("2027-01-05"), time = LocalTime.of(18, 0), minutes = 45, kept = true)
        fun problem(row: SessionRow) = rowProblem(row, listOf(row), exam, exam, availability, now)
        assertNull(problem(row))
        assertEquals("Vous avez cours à cette heure : FRANCAIS.", problem(row.copy(time = LocalTime.of(9, 30))))
        assertEquals("Choisissez un jour avant le contrôle.", problem(row.copy(date = exam)))
        assertEquals("La séance doit finir avant minuit.", problem(row.copy(time = LocalTime.of(23, 30))))
        assertEquals("Cette heure est déjà passée.", problem(row.copy(date = LocalDate.parse("2027-01-03"))))
        // Laissée telle quelle : pas revérifiée, même passée.
        val saved = rowsOfPlan(listOf(task("a", "2027-01-03T16:00:00Z")), DEFAULT_ZONE).single()
        assertNull(problem(saved))
        assertNotNull(problem(saved.copy(minutes = 60)))
    }

    @Test
    fun `heure de debut dans un creneau`() {
        val slot = Slot("2027-01-05T16:00:00Z", "2027-01-05T18:00:00Z")
        val bounds = startBounds(slot, DEFAULT_ZONE, 45, now)!!
        assertEquals(LocalTime.of(17, 0), bounds.min)
        assertEquals(LocalTime.of(18, 15), bounds.max)
        assertEquals(StartTime.At(instantOf("2027-01-05T16:30:00Z")), startInSlot(slot, DEFAULT_ZONE, LocalTime.of(17, 30), 45, now))
        assertEquals(
            StartTime.Refused("Choisissez une heure de début entre 17:00 et 18:15."),
            startInSlot(slot, DEFAULT_ZONE, LocalTime.of(18, 30), 45, now),
        )
        assertNull(startBounds(slot, DEFAULT_ZONE, 150, now))
        assertFalse(warmupDue(now - 1000, now))
        assertTrue(warmupDue(now + 1000, now))
    }
}
