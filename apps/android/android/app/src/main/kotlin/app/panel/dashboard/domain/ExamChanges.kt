package app.panel.dashboard.domain

import app.panel.dashboard.data.model.RevisionPlan
import app.panel.dashboard.data.model.School
import java.text.Collator
import java.time.LocalDate
import java.util.Locale
import kotlin.math.abs

/* Contrôle déplacé ou annulé depuis son plan de révision, porté de panel/revision/exam-changes.ts. */

data class Exam(val ref: String, val date: LocalDate, val subject: String)

sealed interface ExamChange {
    val key: String

    /** `sure` faux : le contrôle a disparu, un autre de la même matière est prévu. */
    data class Moved(val exam: Exam, val sure: Boolean) : ExamChange {
        override val key get() = "${exam.ref}@${exam.date}"
    }

    data object Cancelled : ExamChange {
        override val key get() = "cancelled"
    }
}

class UpcomingHomework(
    val student: Long,
    val school: School,
    /** Dernier jour couvert : au-delà, un contrôle absent ne veut rien dire. */
    val until: LocalDate?,
    val items: List<HomeworkItem>,
)

private val COLLATOR = Collator.getInstance(Locale.FRENCH).apply { strength = Collator.PRIMARY }

private fun sameSubject(a: String, b: String) = synchronized(COLLATOR) { COLLATOR.compare(a.trim(), b.trim()) == 0 }

class FollowedExams(val plans: List<RevisionPlan>, val changes: Map<String, ExamChange>)

fun followExams(plans: List<RevisionPlan>, upcoming: UpcomingHomework?, today: LocalDate): FollowedExams {
    // Aucun devoir du tout : l'école n'a sans doute rien renvoyé, on n'en conclut rien.
    if (upcoming == null || upcoming.items.isEmpty()) return FollowedExams(plans, emptyMap())
    val student = if (upcoming.school == School.PRONOTE) "pronote:${upcoming.student}:" else "${upcoming.student}:"
    val planned = plans.map { it.homeworkRef }.toMutableSet()
    val days = plans.associate { it.id to (dateOf(it.examDate) ?: LocalDate.MIN) }
    val missing = plans.filter { plan ->
        val day = days.getValue(plan.id)
        plan.homeworkRef.startsWith(student) && day > today && (upcoming.until == null || day <= upcoming.until) &&
            upcoming.items.none { it.ref == plan.homeworkRef }
    }

    fun takeExam(plan: RevisionPlan, suits: (LocalDate) -> Boolean): Exam? = upcoming.items
        .filter { it.isExam && it.ref !in planned && sameSubject(it.subject, plan.subject) && suits(it.date) }
        .minByOrNull { abs(daysBetween(it.date, days.getValue(plan.id))) }
        ?.let { Exam(it.ref!!, it.date, it.subject) }
        ?.also { planned += it.ref }

    // Ressaisi pour le même jour (Pronote change l'identifiant avec l'énoncé) : le plan suit, sans rien demander.
    val retyped = missing.mapNotNull { plan ->
        takeExam(plan) { it == days[plan.id] }?.let { plan.id to it.ref }
    }.toMap()
    val changes = buildMap {
        for (plan in plans) {
            val same = upcoming.items.find { it.ref == plan.homeworkRef }
            val change = when {
                same != null && same.date != days[plan.id] ->
                    ExamChange.Moved(Exam(plan.homeworkRef, same.date, same.subject), sure = true)
                plan in missing && plan.id !in retyped ->
                    takeExam(plan) { it > today }?.let { ExamChange.Moved(it, sure = false) } ?: ExamChange.Cancelled
                else -> null
            }
            if (change != null && change.key != plan.dismissedChange) put(plan.id, change)
        }
    }
    return FollowedExams(plans.map { it.copy(homeworkRef = retyped[it.id] ?: it.homeworkRef) }, changes)
}

val ExamChange.badge get() = if (this is ExamChange.Moved) "Contrôle déplacé" else "Contrôle annulé"

/** [examDate] : jour du contrôle, quand le texte autour ne le dit pas. */
fun ExamChange.text(examDate: LocalDate? = null): String {
    val exam = examDate?.let { "Le contrôle du ${fmtDayLong(it)}" } ?: "Ce contrôle"
    return when (this) {
        ExamChange.Cancelled -> "$exam n’est plus dans votre cahier de texte : il semble annulé."
        is ExamChange.Moved -> if (sure) {
            "$exam est déplacé au ${fmtDayLong(this.exam.date)}."
        } else {
            "$exam n’est plus dans votre cahier de texte : il semble déplacé au ${fmtDayLong(this.exam.date)}."
        }
    }
}
