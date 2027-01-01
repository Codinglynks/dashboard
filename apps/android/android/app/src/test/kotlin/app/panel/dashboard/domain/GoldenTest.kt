package app.panel.dashboard.domain

import app.panel.dashboard.TestData
import app.panel.dashboard.data.api.PanelJson
import app.panel.dashboard.data.model.AiMessage
import app.panel.dashboard.data.model.RawGrades
import app.panel.dashboard.data.model.RevisionAvailability
import app.panel.dashboard.data.model.Slot
import java.time.LocalDate
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.int
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import org.junit.Assert.assertEquals
import org.junit.Test

/** Le portage doit donner exactement les nombres du site. */
class GoldenTest {
    private fun cases(name: String) = TestData.golden.getValue(name).jsonArray.map { it.jsonObject }

    private fun JsonObject.text(key: String) = getValue(key).jsonPrimitive.contentOrNull
    private fun JsonObject.number(key: String) = get(key)?.jsonPrimitive?.doubleOrNull
    private fun JsonObject.integer(key: String) = getValue(key).jsonPrimitive.int
    private fun same(where: String, expected: Double?, actual: Double?) {
        assertEquals(where, expected == null, actual == null)
        if (expected != null) assertEquals(where, expected, actual!!, 1e-9)
    }

    @Test
    fun `moyennes, series et badges`() {
        cases("grades").forEachIndexed { index, case ->
            val excluded = case.getValue("excluded").jsonArray.map { it.jsonPrimitive.content }.toSet()
            val book = gradeBook(PanelJson.decodeFromJsonElement<RawGrades>(case.getValue("raw")), excluded)
            val expected = case.getValue("expected").jsonObject
            val periods = expected.getValue("periods").jsonArray.map { it.jsonObject }
            assertEquals(periods.map { it.text("code") }, book.periods.map { it.key })
            periods.zip(book.periods).forEach { (want, period) -> comparePeriod("$index ${period.key}", want, period) }
            val badges = expected.getValue("badges").jsonObject
            assertEquals("$index", badges.integer("star"), book.badges[Badge.STAR])
            assertEquals("$index", badges.integer("bestStudent"), book.badges[Badge.BEST_STUDENT])
            assertEquals("$index", badges.integer("greatStudent"), book.badges[Badge.GREAT_STUDENT])
            assertEquals("$index", badges.integer("stonks"), book.badges[Badge.STONKS])
            assertEquals("$index", badges.integer("keepOnFire"), book.badges[Badge.KEEP_ON_FIRE])
            assertEquals("$index", badges.integer("meh"), book.badges[Badge.MEH])
        }
    }

    private fun comparePeriod(where: String, want: JsonObject, period: Period) {
        same("$where générale", want.number("generalAverage"), period.generalAverage)
        same("$where classe", want.number("classGeneralAverage"), period.classGeneralAverage)
        assertEquals("$where série", want.integer("streak"), period.streak)
        assertEquals("$where record", want.integer("maxStreak"), period.maxStreak)
        val history = want.getValue("history").jsonArray.map { it.jsonPrimitive.doubleOrNull }
        assertEquals(where, history.size, period.history.size)
        history.zip(period.history).forEach { (average, point) -> same("$where historique", average, point.average) }
        val subjects = want.getValue("subjects").jsonArray.map { it.jsonObject }
        assertEquals(where, subjects.map { it.text("code") }, period.subjects.keys.toList())
        subjects.zip(period.subjects.values).forEach { (expected, subject) ->
            val at = "$where ${subject.key}"
            assertEquals(at, expected.text("name"), subject.name)
            same(at, expected.number("average"), subject.average)
            same("$at classe", expected.number("classAverage"), subject.classAverage)
            assertEquals(at, expected.integer("streak"), subject.streak)
            val grades = expected.getValue("grades").jsonArray.map { it.jsonObject }
            assertEquals(at, grades.map { it.text("id") }, subject.grades.map { it.id })
            grades.zip(subject.grades).forEach { (grade, actual) ->
                same("$at ${actual.id}", grade.number("value"), actual.value)
                assertEquals("$at ${actual.id}", grade.text("streak"), actual.streak.name)
                assertEquals("$at ${actual.id}", grade.getValue("badges").jsonArray.size, actual.badges.size)
            }
        }
    }

    @Test
    fun `objectifs de moyenne`() {
        cases("goals").forEachIndexed { index, case ->
            val grades = case.getValue("grades").jsonArray.map { it.jsonObject }.map {
                Grade(
                    id = "", name = "", subjectKey = "", subjectName = "",
                    value = it.number("value"), scale = it.number("scale")!!, coef = it.number("coef")!!,
                    isSignificant = it.getValue("isSignificant").jsonPrimitive.booleanOrNull!!,
                )
            }
            val tests = case["tests"]?.jsonPrimitive?.intOrNull
            val plan = planGoal(grades, case.number("target")!!, case.number("coef")!!, tests, case.number("maxGrade")!!)
            val expected = case.getValue("expected").jsonObject
            assertEquals("$index", expected.integer("tests"), plan.tests)
            when (val result = plan.result) {
                is GoalResult.Needed -> {
                    assertEquals("$index", "needed", expected.text("status"))
                    assertEquals("$index", expected.number("value")!!, result.value, 1e-9)
                }
                GoalResult.Reached -> assertEquals("$index", "reached", expected.text("status"))
                GoalResult.Impossible -> assertEquals("$index", "impossible", expected.text("status"))
                GoalResult.Unknown -> assertEquals("$index", "unknown", expected.text("status"))
            }
        }
    }

    private fun slots(element: JsonElement) =
        PanelJson.decodeFromJsonElement<List<Slot>>(element).map { instantOf(it.start) to instantOf(it.end) }

    @Test
    fun `objectifs demandes a l'IA sans cle`() {
        cases("keyless").forEachIndexed { index, case ->
            val sessions = case.getValue("sessions").jsonArray.map { it.jsonObject.integer("daysBefore") to it.jsonObject.integer("minutes") }
            val expected = PanelJson.decodeFromJsonElement<List<AiMessage>>(case.getValue("expected"))
            assertEquals("$index", expected, keylessObjectives(case.text("subject")!!, case.text("statement")!!, sessions))
        }
        cases("keylessAnswers").forEach { case ->
            val expected = PanelJson.decodeFromJsonElement<List<String?>?>(case.getValue("expected"))
            assertEquals("$case", expected, readKeylessObjectives(case.getValue("answer"), 3))
        }
    }

    @Test
    fun `seances de revision`() {
        cases("revisions").forEachIndexed { index, case ->
            val expected = case.getValue("expected").jsonObject
            val proposal = proposeRevision(
                examDate = LocalDate.parse(case.text("examDate")),
                availability = PanelJson.decodeFromJsonElement<RevisionAvailability>(case.getValue("availability")),
                now = case.getValue("now").jsonPrimitive.long,
                count = case["count"]?.jsonPrimitive?.intOrNull,
                minutes = case.integer("minutes"),
                kept = PanelJson.decodeFromJsonElement(case.getValue("kept")),
            )
            assertEquals("$index", slots(expected.getValue("sessions")), proposal.sessions.map { instantOf(it.start) to instantOf(it.end) })
            assertEquals("$index", expected.integer("wanted"), proposal.wanted)
            val alternative = (expected["alternative"] as? JsonObject)?.let { Alternative(it.integer("count"), it.integer("minutes")) }
            assertEquals("$index", alternative, proposal.alternative)
        }
    }

    @Test
    fun `jours vises avant un controle`() = cases("targets").forEach { case ->
        val expected = case.getValue("expected").jsonArray.map { it.jsonPrimitive.int }
        assertEquals("$case", expected, revisionTargets(case.integer("days"), case.integer("count")))
    }
}
