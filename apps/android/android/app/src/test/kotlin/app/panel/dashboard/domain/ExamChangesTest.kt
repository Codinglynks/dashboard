package app.panel.dashboard.domain

import app.panel.dashboard.data.model.RevisionPlan
import app.panel.dashboard.data.model.School
import java.time.LocalDate
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Mêmes cas que apps/web/test/exam-changes.test.ts. */
class ExamChangesTest {
    private val today = LocalDate.parse("2027-01-04")

    private fun plan(id: String = "p", ref: String = "1201:9107", date: String = "2027-01-12", dismissed: String? = null) =
        RevisionPlan(id, ref, "MATHEMATIQUES", date, dismissed)

    private fun exam(id: Long, date: String, subject: String = "MATHEMATIQUES", isExam: Boolean = true, prefix: String = "1201") =
        HomeworkItem(id, "$prefix:$id", LocalDate.parse(date), subject, "", isExam = isExam)

    private fun upcoming(vararg items: HomeworkItem, student: Long = 1201, school: School = School.ECOLE_DIRECTE, until: String? = null) =
        UpcomingHomework(student, school, until?.let(LocalDate::parse), items.toList())

    private val french = exam(1, "2027-01-06", "FRANCAIS", isExam = false)

    private fun change(list: UpcomingHomework?, plan: RevisionPlan = plan()) = followExams(listOf(plan), list, today).changes["p"]

    @Test
    fun `rien a signaler a la meme date`() {
        assertNull(change(upcoming(exam(9107, "2027-01-12"))))
        assertNull(change(upcoming(exam(9107, "2027-01-12", isExam = false))))
    }

    @Test
    fun `deplace`() {
        val change = change(upcoming(exam(9107, "2027-01-14")))!!
        assertEquals("1201:9107@2027-01-14", change.key)
        assertEquals("Le contrôle du mardi 12 janvier est déplacé au jeudi 14 janvier.", change.text(LocalDate.parse("2027-01-12")))
    }

    @Test
    fun `disparu, avec un autre controle de la matiere`() {
        val change = change(
            upcoming(
                exam(4, "2027-01-07", isExam = false),
                exam(2, "2027-01-13", "FRANCAIS"),
                exam(3, "2027-01-15", "Mathématiques"),
                exam(5, "2027-01-29"),
            ),
        ) as ExamChange.Moved
        assertEquals("1201:3", change.exam.ref)
        assertTrue("semble déplacé au vendredi 15 janvier" in change.text())
    }

    @Test
    fun `disparu sans equivalent`() {
        assertEquals(ExamChange.Cancelled, change(upcoming(french)))
        val plans = listOf(plan(), plan("q", "1201:9200", "2027-01-20"))
        assertEquals(ExamChange.Cancelled, followExams(plans, upcoming(exam(9200, "2027-01-20")), today).changes["p"])
    }

    @Test
    fun `ne conclut rien sans liste sure`() {
        assertNull(change(null))
        assertNull(change(upcoming()))
        assertNull(change(upcoming(french, student = 120)))
        assertNull(change(upcoming(french, school = School.PRONOTE)))
        assertNull(change(upcoming(french), plan(date = "2027-01-02")))
        assertNull(change(upcoming(french), plan(date = "2027-01-04")))
        assertNull(change(upcoming(french, until = "2027-01-11")))
        assertEquals(ExamChange.Cancelled, change(upcoming(french, until = "2027-01-12")))
    }

    @Test
    fun `enonce modifie dans Pronote`() {
        val followed = followExams(
            listOf(plan(ref = "pronote:12:55")),
            upcoming(
                exam(77, "2027-01-12", prefix = "pronote:12"),
                exam(78, "2027-01-15", prefix = "pronote:12"),
                student = 12,
                school = School.PRONOTE,
            ),
            today,
        )
        assertEquals("pronote:12:77", followed.plans.single().homeworkRef)
        assertTrue(followed.changes.isEmpty())
    }

    @Test
    fun `garder le plan vaut pour ce changement seulement`() {
        val kept = plan(dismissed = "1201:9107@2027-01-14")
        assertNull(change(upcoming(exam(9107, "2027-01-14")), kept))
        assertEquals("1201:9107@2027-01-18", change(upcoming(exam(9107, "2027-01-18")), kept)?.key)
        assertNull(change(upcoming(french), plan(dismissed = "cancelled")))
    }

    @Test
    fun `deux plans ne suivent pas le meme controle`() {
        val plans = listOf(plan(), plan("q", "1201:9108", "2027-01-19"))
        val changes = followExams(plans, upcoming(exam(3, "2027-01-15")), today).changes.values
        assertEquals(1, changes.count { it is ExamChange.Moved })
        assertEquals(1, changes.count { it is ExamChange.Cancelled })
    }
}
