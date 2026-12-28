package app.panel.dashboard.domain

import java.time.LocalDate
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

/* Objectif de moyenne d'une matière, porté de apps/web/src/edp/grade-goals.ts. */

sealed interface GoalResult {
    /** Note minimale à obtenir, sur 20. */
    data class Needed(val value: Double) : GoalResult
    data object Reached : GoalResult
    data object Impossible : GoalResult

    /** Moyenne incalculable. */
    data object Unknown : GoalResult
}

data class GoalPlan(val result: GoalResult, val tests: Int)

private const val SCALE = 20
private const val MAX_AUTO_TESTS = 10

private fun upcoming(value: Double, coef: Double) =
    Grade(id = "", name = "", subjectKey = "", subjectName = "", value = value, coef = coef)

fun goalResult(grades: List<Grade>, target: Double, coef: Double): GoalResult {
    fun averageWith(hundredths: Int) = averageOf(grades + upcoming(hundredths / 100.0, coef))
    val current = averageOf(grades)
    if (current != null && current >= target) return GoalResult.Reached
    val best = averageWith(SCALE * 100) ?: return GoalResult.Unknown
    if (best < target) return GoalResult.Impossible
    var low = 0
    var high = SCALE * 100
    while (low < high) {
        val middle = (low + high) / 2
        if ((averageWith(middle) ?: 0.0) >= target) high = middle else low = middle + 1
    }
    // La moyenne affichée est arrondie : 15,99 suffirait à passer de 14 à 15. La note exacte (16) est annoncée.
    return GoalResult.Needed(min(SCALE.toDouble(), max(high / 100.0, exactGrade(grades, target, coef))))
}

/** Répartit l'objectif sur plusieurs contrôles quand un seul ne suffit pas, ou demanderait plus que [maxGrade]. */
fun planGoal(grades: List<Grade>, target: Double, coef: Double, tests: Int?, maxGrade: Double): GoalPlan {
    fun plan(count: Int) = GoalPlan(goalResult(grades, target, coef * count), count)
    if (tests != null && tests > 0) return plan(tests)
    val limit = if (target < maxGrade) maxGrade else SCALE.toDouble()
    var result = plan(1)
    while (result.tests < MAX_AUTO_TESTS) {
        val current = result.result
        val tooHard = current is GoalResult.Impossible || (current is GoalResult.Needed && current.value > limit)
        if (!tooHard) break
        result = plan(result.tests + 1)
    }
    return result
}

private fun exactGrade(grades: List<Grade>, target: Double, coef: Double): Double {
    val counted = grades.filter { it.isSignificant && it.value != null }
    val sum = counted.sumOf { it.value!! * 20 / it.scale * it.coef }
    val needed = (target * (counted.sumOf { it.coef } + coef) - sum) / coef
    // Marge pour les erreurs de calcul flottant : 16,000000001 reste 16.
    return ceil(needed * 100 - 1e-6) / 100
}

/** Matière d'un objectif : son nom, connu aussi des notes synchronisées ; le code départage deux homonymes. */
fun goalSubject(subjects: Map<String, Subject>, key: String): String {
    val name = subjectCode(subjects[key]?.name.orEmpty()).ifEmpty { key }
    val homonym = subjects.any { (other, subject) -> other != key && !subject.isCategory && subjectCode(subject.name) == name }
    return if (homonym) "$name:$key" else name
}

/** Période d'un objectif, avec son année scolaire (d'août à juillet) : `A001` revient chaque année. */
fun goalPeriod(start: LocalDate, key: String) = "${start.year - if (start.monthValue < 8) 1 else 0}:$key"

/** Moyenne visée proposée d'office : l'entier au-dessus de la moyenne actuelle. */
fun suggestedTarget(average: Double?) = min(20.0, floor(average ?: 11.0) + 1)
