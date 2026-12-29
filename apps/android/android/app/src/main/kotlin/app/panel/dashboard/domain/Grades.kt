package app.panel.dashboard.domain

import app.panel.dashboard.data.model.Discipline
import app.panel.dashboard.data.model.GradeSettings
import app.panel.dashboard.data.model.PeriodSubjects
import app.panel.dashboard.data.model.RawGrade
import app.panel.dashboard.data.model.RawGrades
import app.panel.dashboard.data.model.RawPeriod
import app.panel.dashboard.data.model.RawSkill
import app.panel.dashboard.data.model.StoredGrade
import java.text.Normalizer
import java.time.LocalDate
import java.time.ZoneOffset
import java.util.Locale
import kotlin.math.ceil

/*
 * Tri et moyennes des notes, portés d'Ecole Directe Plus (MIT, Copyright (c) 2024 Magic-Fish) : `gradesStore.js` et
 * `gradesTools.js`. Les nombres doivent rester identiques à ceux du site.
 */

enum class Badge(val label: String, val description: String) {
    STAR("La note parfaite", "Obtenir la note maximale"),
    BEST_STUDENT("Meilleure note", "Obtenir la meilleure note de la classe"),
    GREAT_STUDENT("Au-dessus de la classe", "Obtenir une note supérieure à la moyenne de la classe"),
    STONKS("En progression", "Obtenir une note supérieure à sa moyenne dans la matière"),
    KEEP_ON_FIRE("Série", "Augmenter ou maintenir sa moyenne"),
    MEH("Régularité", "Obtenir une note égale à sa moyenne dans la matière"),
}

enum class Streak { NONE, KEPT, BROKEN }

data class Skill(val id: String, val name: String, val description: String, val level: Int?) {
    val title get() = name.ifBlank { description }
    val label get() = level?.let { LEVELS[it - 1] } ?: "Non évaluée"

    companion object {
        val LEVELS = listOf("Non atteint", "Partiellement atteint", "Atteint", "Dépassé")
    }
}

data class Grade(
    val id: String,
    val name: String,
    val type: String = "",
    val subjectKey: String,
    val subjectName: String,
    /** Null si la note n'est pas un nombre ; [mark] dit alors pourquoi (Abs, Disp, NE, EA, Comp). */
    val value: Double?,
    val mark: String? = null,
    val scale: Double = 20.0,
    val coef: Double = 1.0,
    val date: LocalDate? = null,
    val entryDate: LocalDate? = null,
    val classAverage: Double? = null,
    val classMin: Double? = null,
    val classMax: Double? = null,
    val isSignificant: Boolean = true,
    val streak: Streak = Streak.NONE,
    val badges: Set<Badge> = emptySet(),
    val skills: List<Skill> = emptyList(),
    val comment: String = "",
    val subjectFile: String = "",
    val correctionFile: String = "",
    /** Fausse pour une note simulée. */
    val isReal: Boolean = true,
) {
    val label get() = value?.let(::fmtGrade) ?: mark ?: "N/A"

    /** Évaluation sans note : seules ses compétences sont à montrer. */
    val skillsOnly get() = mark == SKILLS_MARK
}

data class Subject(
    val key: String,
    val name: String,
    val coef: Double = 1.0,
    val isCategory: Boolean = false,
    /** Matière principale d'une sous-matière (« Français - Écrit »). */
    val parentKey: String? = null,
    val teachers: List<String> = emptyList(),
    val appreciations: List<String> = emptyList(),
    val rank: String = "",
    val size: String = "",
    val average: Double? = null,
    val classAverage: Double? = null,
    val minAverage: Double? = null,
    val maxAverage: Double? = null,
    val grades: List<Grade> = emptyList(),
    val streak: Int = 0,
    /** Retirée du calcul des moyennes par l'utilisateur. */
    val excluded: Boolean = false,
)

data class HistoryPoint(val date: LocalDate?, val average: Double?, val classAverage: Double?)

data class Period(
    val key: String,
    val name: String,
    val start: LocalDate?,
    val end: LocalDate?,
    val headTeacher: String = "",
    val headTeacherAppreciation: String = "",
    val isMockExam: Boolean = false,
    val subjects: Map<String, Subject> = emptyMap(),
    val generalAverage: Double? = null,
    val classGeneralAverage: Double? = null,
    val streak: Int = 0,
    val maxStreak: Int = 0,
    val history: List<HistoryPoint> = emptyList(),
) {
    /** Notes de la période, de la plus récente à la plus ancienne. */
    val grades get() = subjects.values.flatMap { it.grades }.sortedByDescending { it.date }
}

data class GradeBook(
    val periods: List<Period>,
    val defaultPeriod: String?,
    val lastGrades: List<Grade>,
    val badges: Map<Badge, Int>,
    val settings: GradeSettings,
) {
    fun period(key: String?) = periods.find { it.key == key } ?: periods.find { it.key == defaultPeriod }
}

/** Note ajoutée par l'utilisateur pour voir son effet ; jamais envoyée. */
data class SimulatedGrade(
    val id: String,
    val period: String,
    val subject: String,
    val name: String,
    val value: Double,
    val scale: Double,
    val coef: Double,
)

fun excludedKey(period: String, subject: String) = "$period:$subject"

fun fmtGrade(value: Double): String {
    val rounded = Math.round(value * 100) / 100.0
    return if (rounded % 1.0 == 0.0) rounded.toLong().toString() else rounded.toString().replace('.', ',')
}

fun fmtAverage(value: Double?): String = value?.let(::fmtGrade) ?: "N/A"

// --- Moyennes ---

private class Weighted(val value: Double?, val coef: Double, val scale: Double = 20.0)

private fun rawAverage(list: List<Weighted>): Double? {
    val valid = list.filter { it.value != null }
    if (valid.isEmpty()) return null
    val coefs = valid.sumOf { it.coef }
    // Tous les coefficients à zéro : moyenne simple.
    if (coefs == 0.0) return valid.sumOf { it.value!! * 20 / it.scale } / valid.size
    val average = valid.sumOf { it.value!! * 20 / it.scale * it.coef } / coefs
    return average.takeIf { coefs > 0 && it.isFinite() }
}

private fun average(list: List<Weighted>) = rawAverage(list)?.let { Math.round(it * 100) / 100.0 }

fun averageOf(grades: List<Grade>): Double? =
    average(grades.filter { it.isSignificant }.map { Weighted(it.value, it.coef, it.scale) })

private fun classAverageOf(grades: List<Grade>): Double? =
    rawAverage(grades.filter { it.isSignificant }.map { Weighted(it.classAverage, it.coef, it.scale) })
        ?.let { ceil(it * 100) / 100 }

private fun subSubjectCoefs(subjects: Map<String, Subject>, parent: String) =
    subjects.filterKeys { it != parent && parent in it }.values.sumOf { it.coef }

private fun generalAverage(subjects: Map<String, Subject>, value: (Subject) -> Double?): Double? = average(
    subjects.values.filter { !it.isCategory && !it.excluded }.map { subject ->
        val parent = subject.parentKey
        val factor = if (parent == null) {
            1.0
        } else {
            subSubjectCoefs(subjects, parent).let { if (it == 0.0) 0.0 else subject.coef / it }
        }
        Weighted(value(subject), subject.coef * factor)
    },
)

private fun categoryAverage(subjects: Map<String, Subject>, category: Subject): Double? = average(
    subjects.values.dropWhile { it.key != category.key }.drop(1).takeWhile { !it.isCategory }.filter { !it.excluded }
        .map { subject ->
            val parent = subject.parentKey
            val factor = if (parent == null) {
                1.0
            } else {
                val sum = subSubjectCoefs(subjects, parent)
                if (sum == 0.0) 0.0 else (subjects[parent]?.coef ?: 1.0) / sum
            }
            Weighted(subject.average, subject.coef * factor)
        },
)

private fun withCategoryAverages(subjects: Map<String, Subject>) = subjects.mapValues { (_, subject) ->
    if (subject.isCategory) subject.copy(average = categoryAverage(subjects, subject)) else subject
}

// --- Lecture des réponses de l'école ---

private const val SKILLS_MARK = "Comp"
private val MARKS = listOf("Abs", "Disp", "NE", "EA")

private fun number(value: String): Double? =
    Regex("^\\s*[-+]?\\d*\\.?\\d+").find(value.replace(',', '.'))?.value?.trim()?.toDoubleOrNull()

private fun skillsOf(raw: List<RawSkill>) = raw.map { skill ->
    Skill(
        skill.idElemProg,
        skill.libelleCompetence,
        skill.descriptif,
        number(skill.valeur)?.toInt()?.takeIf { it in 1..Skill.LEVELS.size },
    )
}

private fun subjectOf(raw: Discipline, categoryIndex: Int, period: String, excluded: Set<String>): Subject {
    val key = if (raw.groupeMatiere) "category$categoryIndex" else raw.codeMatiere + raw.codeSousMatiere
    val name = if (raw.sousMatiere) {
        "${raw.codeMatiere} - ${raw.codeSousMatiere}"
    } else {
        raw.discipline.replaceFirst(". ", ".").replaceFirst(".", ". ")
    }
    return Subject(
        key = key,
        name = name,
        coef = number(raw.coef) ?: 0.0,
        isCategory = raw.groupeMatiere,
        parentKey = raw.codeMatiere.takeIf { raw.sousMatiere },
        teachers = raw.professeurs.map { it.nom }.filter { it.isNotBlank() },
        appreciations = raw.appreciations.map { it.appreciation }.filter { it.isNotBlank() },
        rank = raw.rang,
        size = raw.effectif,
        classAverage = number(raw.moyenneClasse),
        minAverage = number(raw.moyenneMin),
        maxAverage = number(raw.moyenneMax),
        excluded = !raw.groupeMatiere && excludedKey(period, key) in excluded,
    )
}

private fun gradeOf(raw: RawGrade, subjectKey: String): Grade {
    val mark = MARKS.find { it in raw.valeur } ?: if (raw.valeur.isEmpty()) SKILLS_MARK else null
    return Grade(
        id = raw.id,
        name = raw.devoir,
        type = raw.typeDevoir,
        subjectKey = subjectKey,
        subjectName = raw.libelleMatiere,
        value = if (mark == null) number(raw.valeur) else null,
        mark = mark,
        scale = number(raw.noteSur) ?: 20.0,
        coef = number(raw.coef) ?: 1.0,
        date = dateOf(raw.date),
        entryDate = dateOf(raw.dateSaisie),
        classAverage = number(raw.moyenneClasse),
        classMin = number(raw.minClasse),
        classMax = number(raw.maxClasse),
        isSignificant = !raw.nonSignificatif,
        skills = skillsOf(raw.elementsProgramme),
        comment = raw.commentaire,
        subjectFile = raw.uncSujet,
        correctionFile = raw.uncCorrige,
    )
}

/** Badges d'une note ; `before` est la moyenne de la matière avant elle. */
private fun badgesOf(grade: Grade, before: Double?): Set<Badge> {
    val value = grade.value ?: return emptySet()
    val onTwenty = value / grade.scale * 20
    return buildSet {
        if (value == grade.scale) add(Badge.STAR)
        if (value == grade.classMax) add(Badge.BEST_STUDENT)
        if (grade.classAverage != null && value > grade.classAverage) add(Badge.GREAT_STUDENT)
        if (before != null && onTwenty > before) add(Badge.STONKS)
        if (grade.streak == Streak.KEPT) add(Badge.KEEP_ON_FIRE)
        if (onTwenty == before) add(Badge.MEH)
    }
}

private fun Period.adding(raw: RawGrade): Period {
    val key = raw.codeMatiere + raw.codeSousMatiere
    // Matière absente de la période (changement d'année) : recréée d'après la note.
    val subject = subjects[key] ?: Subject(key, raw.libelleMatiere.ifBlank { key }, average = 20.0)
    val parsed = gradeOf(raw, key)
    val withNew = subject.grades + parsed
    val average = averageOf(withNew)
    val reference = if (subject.grades.any { it.isSignificant }) subject.average else generalAverage ?: 10.0
    val kept = parsed.value != null && parsed.isSignificant && reference != null && average != null && reference <= average
    val broken = !kept && parsed.isSignificant && parsed.mark == null
    val streak = when {
        kept -> streak + 1
        broken -> streak - subject.streak
        else -> streak
    }
    val grade = parsed.copy(streak = if (kept) Streak.KEPT else Streak.NONE)
        .let { it.copy(badges = badgesOf(it, subject.average)) }
    val previous = if (broken) {
        subject.grades.map { if (it.streak == Streak.KEPT) it.copy(streak = Streak.BROKEN) else it }
    } else {
        subject.grades
    }
    val updated = withCategoryAverages(
        subjects + (
            key to subject.copy(
                average = average,
                classAverage = classAverageOf(withNew),
                grades = previous + grade,
                streak = if (kept) subject.streak + 1 else if (broken) 0 else subject.streak,
            )
            ),
    )
    val general = generalAverage(updated) { it.average }
    val classGeneral = generalAverage(updated) { it.classAverage }
    return copy(
        subjects = updated,
        generalAverage = general,
        classGeneralAverage = classGeneral,
        streak = streak,
        maxStreak = maxOf(maxStreak, streak),
        history = history + HistoryPoint(grade.date, general, classGeneral),
    )
}

private fun Period.simulating(grades: List<SimulatedGrade>): Period {
    val added = grades.filter { it.period == key && it.subject in subjects }
    if (added.isEmpty()) return this
    val updated = withCategoryAverages(
        subjects.mapValues { (subjectKey, subject) ->
            val extra = added.filter { it.subject == subjectKey }.map {
                Grade(
                    id = it.id,
                    name = it.name,
                    subjectKey = subjectKey,
                    subjectName = subject.name,
                    value = it.value,
                    scale = it.scale,
                    coef = it.coef,
                    date = PanelClock.today(DEFAULT_ZONE),
                    isReal = false,
                )
            }
            if (extra.isEmpty()) subject else (subject.grades + extra).let { subject.copy(grades = it, average = averageOf(it)) }
        },
    )
    return copy(subjects = updated, generalAverage = generalAverage(updated) { it.average })
}

/** Toutes les périodes, triées et calculées, avec les matières retirées et les notes simulées de l'utilisateur. */
fun gradeBook(
    raw: RawGrades,
    excluded: Set<String> = emptySet(),
    simulated: List<SimulatedGrade> = emptyList(),
): GradeBook {
    val source = attachToPeriods(raw)
    val periods = linkedMapOf<String, Period>()
    for (period in source.periodes) {
        var categories = 0
        val subjects = period.ensembleMatieres.disciplines.associate { discipline ->
            val subject = subjectOf(discipline, categories, period.codePeriode, excluded)
            if (subject.isCategory) categories++
            subject.key to subject
        }
        periods[period.codePeriode] = Period(
            key = period.codePeriode,
            name = period.periode,
            start = dateOf(period.dateDebut),
            end = dateOf(period.dateFin),
            headTeacher = period.ensembleMatieres.nomPP,
            headTeacherAppreciation = period.ensembleMatieres.appreciationPP,
            isMockExam = period.examenBlanc,
            subjects = subjects,
        )
    }
    for (grade in source.notes) {
        val code = periodCode(grade.codePeriode, periods) ?: continue
        periods[code] = periods.getValue(code).adding(grade)
    }
    // Périodes vides et examens blancs retirés ; en début d'année, la première reste affichée.
    val shown = periods.values.filter { p -> !p.isMockExam && p.subjects.values.any { it.grades.isNotEmpty() } }
        .ifEmpty { periods.values.take(1) }
    val now = PanelClock.now()
    val past = shown.count { p -> p.end != null && now > p.end.atStartOfDay(ZoneOffset.UTC).toInstant() }
    val all = periods.values.flatMap { p -> p.subjects.values.flatMap { it.grades } }
    return GradeBook(
        periods = shown.map { it.simulating(simulated) },
        defaultPeriod = shown.getOrNull(past.coerceAtMost(shown.size - 1))?.key,
        lastGrades = all.sortedBy { it.entryDate ?: LocalDate.MIN }.takeLast(3).reversed(),
        badges = Badge.entries.associateWith { badge -> all.count { badge in it.badges } },
        settings = raw.parametrage,
    )
}

/** Un examen blanc compte dans la période à laquelle il se rattache (« A001X001 » → « A001 »). */
private fun periodCode(code: String, periods: Map<String, Period>): String? {
    val period = periods[code] ?: return null
    if (!period.isMockExam) return code
    val parent = code.take(4)
    if (parent in periods) return parent
    val keys = periods.keys.toList()
    return keys.getOrNull(keys.indexOf(code) - 1)
}

// --- Périodes : apps/web/src/edp/adapter.ts ---

data class PeriodInfo(val code: String, val name: String, val start: LocalDate, val end: LocalDate)

fun periodsOf(raw: RawGrades): List<PeriodInfo> = raw.periodes.mapNotNull { period ->
    if (period.annuel || period.examenBlanc || period.codePeriode.isEmpty()) return@mapNotNull null
    PeriodInfo(
        period.codePeriode,
        period.periode,
        dateOf(period.dateDebut) ?: return@mapNotNull null,
        dateOf(period.dateFin) ?: return@mapNotNull null,
    )
}.sortedBy { it.start }

/** Période qui contient cette date, sinon la plus proche avant, sinon la première. */
fun periodForDate(date: LocalDate?, periods: List<PeriodInfo>): PeriodInfo? {
    if (date == null) return periods.firstOrNull()
    return periods.find { date >= it.start && date <= it.end }
        ?: periods.lastOrNull { it.end < date }
        ?: periods.firstOrNull()
}

/** Notes dont la période est inconnue (supprimée, code vide) : rattachées par leur date. */
private fun attachToPeriods(raw: RawGrades): RawGrades {
    val known = raw.periodes.map { it.codePeriode }.toSet()
    if (raw.notes.all { it.codePeriode in known }) return raw
    val periods = periodsOf(raw)
    return raw.copy(
        notes = raw.notes.map { note ->
            if (note.codePeriode in known) {
                note
            } else {
                note.copy(codePeriode = periodForDate(dateOf(note.date), periods)?.code ?: note.codePeriode)
            }
        },
    )
}

/** Code stable d'une matière, sans accents. */
fun subjectCode(subject: String): String = Normalizer.normalize(subject, Normalizer.Form.NFD)
    .replace(Regex("\\p{Mn}+"), "")
    .uppercase(Locale.ROOT)
    .replace(Regex("[^A-Z0-9]+"), "_")
    .trim('_')

/** Notes enregistrées par la synchronisation, au format de l'école, dans les vraies périodes si elles sont connues. */
fun rawFromStored(list: List<StoredGrade>, periods: List<PeriodInfo> = emptyList()): RawGrades {
    val disciplines = list.map { it.subject }.distinct().sortedWith(String.CASE_INSENSITIVE_ORDER).map {
        Discipline(codeMatiere = subjectCode(it), discipline = it, coef = "1")
    }
    val dates = list.mapNotNull { it.date }.sorted()
    val today = PanelClock.today(DEFAULT_ZONE).toString()
    val shown = periods.ifEmpty {
        val start = dateOf(dates.firstOrNull() ?: today) ?: LocalDate.MIN
        listOf(PeriodInfo("ANNEE", "Année", start, dateOf(dates.lastOrNull() ?: today) ?: start))
    }
    return RawGrades(
        periodes = shown.map {
            RawPeriod(
                codePeriode = it.code,
                periode = it.name,
                dateDebut = it.start.toString(),
                dateFin = it.end.toString(),
                ensembleMatieres = PeriodSubjects(disciplines = disciplines),
            )
        },
        notes = list.map { grade ->
            RawGrade(
                id = grade.ref,
                devoir = grade.title?.trim().orEmpty().ifEmpty { grade.subject },
                codePeriode = periodForDate(grade.date?.let(::dateOf), shown)?.code.orEmpty(),
                codeMatiere = subjectCode(grade.subject),
                libelleMatiere = grade.subject,
                coef = grade.coef ?: "1",
                noteSur = grade.outOf ?: "20",
                valeur = grade.value?.takeIf { it.isNotBlank() } ?: if (grade.skills.isEmpty()) "NE" else "",
                date = grade.date ?: today,
                dateSaisie = grade.date ?: today,
                moyenneClasse = grade.classAvg.orEmpty(),
                elementsProgramme = grade.skills.map { RawSkill(it.id, it.name, valeur = it.level?.toString().orEmpty()) },
            )
        },
        parametrage = GradeSettings(coefficientNote = true),
    )
}
