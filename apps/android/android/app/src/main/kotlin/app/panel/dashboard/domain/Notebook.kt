package app.panel.dashboard.domain

import app.panel.dashboard.data.model.DaySubject
import app.panel.dashboard.data.model.HomeworkSummary
import app.panel.dashboard.data.model.RevisionPlan
import app.panel.dashboard.data.model.RevisionRemoval
import app.panel.dashboard.data.model.School
import app.panel.dashboard.data.model.SchoolDocument
import app.panel.dashboard.data.model.Task
import java.time.LocalDate
import java.time.ZoneId

/* Cahier de textes : devoirs et tâches mélangés, porté de sorters.js et tasks-adapter.ts. */

fun homeworkRef(student: Long, id: Long, school: School) =
    if (school == School.PRONOTE) "pronote:$student:$id" else "$student:$id"

sealed interface NotebookItem {
    val key: String
    val isDone: Boolean
}

data class HomeworkItem(
    val id: Long,
    val ref: String?,
    val date: LocalDate,
    val subject: String,
    val subjectCode: String,
    val teacher: String = "",
    val isExam: Boolean = false,
    /** Faux : contenu de séance seul, rien à faire. */
    val isHomework: Boolean = true,
    override val isDone: Boolean = false,
    val givenOn: LocalDate? = null,
    val content: String = "",
    val files: List<SchoolDocument> = emptyList(),
    val sessionContent: String = "",
    val sessionFiles: List<SchoolDocument> = emptyList(),
    /** Énoncé et pièces jointes lus (liste des devoirs à venir : non). */
    val isDetailed: Boolean = false,
) : NotebookItem {
    override val key get() = "h$id"
}

data class TaskItem(val task: Task, val change: ExamChange? = null) : NotebookItem {
    override val key get() = "t${task.id}"
    override val isDone get() = task.isDone
}

typealias Notebook = Map<LocalDate, List<NotebookItem>>

fun homeworkOf(summary: HomeworkSummary, date: LocalDate, ref: (Long) -> String?) = HomeworkItem(
    id = summary.idDevoir,
    ref = ref(summary.idDevoir),
    date = date,
    subject = summary.matiere,
    subjectCode = summary.codeMatiere,
    isExam = summary.interrogation,
    isHomework = summary.aFaire,
    isDone = summary.effectue,
    givenOn = dateOf(summary.donneLe),
)

fun homeworkOf(subject: DaySubject, date: LocalDate, ref: (Long) -> String?): HomeworkItem? {
    val body = subject.aFaire
    val session = subject.contenuDeSeance ?: body?.contenuDeSeance
    if (body == null && session == null) return null
    return HomeworkItem(
        id = subject.id,
        ref = ref(subject.id),
        date = date,
        subject = subject.matiere,
        subjectCode = subject.codeMatiere,
        teacher = subject.nomProf,
        isExam = subject.interrogation,
        isHomework = body != null,
        isDone = body?.effectue ?: false,
        givenOn = body?.let { dateOf(it.donneLe) },
        content = body?.contenu.orEmpty(),
        files = body?.documents.orEmpty(),
        sessionContent = session?.contenu.orEmpty(),
        sessionFiles = session?.documents.orEmpty(),
        isDetailed = true,
    )
}

/** Jour où la tâche apparaît dans le Cahier de textes. */
fun notebookDate(task: Task, zone: ZoneId, today: LocalDate): LocalDate {
    // Séance de révision : le jour où elle a lieu, et non celui du contrôle.
    if (task.planId != null && task.scheduledStart != null) return dayOf(task.scheduledStart, zone)
    if (task.linkedRef != null && task.linkedDate != null) dateOf(task.linkedDate)?.let { return it }
    if (task.dueAt != null) return dayOf(task.dueAt, zone)
    if (task.isDone && task.completedAt != null) return dayOf(task.completedAt, zone)
    return today
}

/** Jamais affichée : dérivée d'un devoir pour le planifier, ou importée pour un devoir déjà présent. */
fun isHiddenTask(task: Task, homeworkRefs: Set<String>) =
    task.source == "ecoledirecte" || (task.sourceRef != null && task.sourceRef in homeworkRefs)

private val TASK_ORDER = compareBy<Task>(
    { it.priority.rank },
    { it.dueAt ?: "9" },
    { it.scheduledStart ?: "9" },
    { it.createdAt },
    { it.id },
)

/** Devoirs puis tâches de chaque jour ; une tâche liée suit immédiatement son devoir. */
fun mergeNotebook(
    homework: Map<LocalDate, List<HomeworkItem>>,
    tasks: List<Task>,
    zone: ZoneId,
    today: LocalDate,
    changes: Map<String, ExamChange> = emptyMap(),
): Notebook {
    val refs = homework.values.flatten().filter { it.isHomework }.mapNotNull { it.ref }.toSet()
    val byDay = tasks.sortedWith(TASK_ORDER).filterNot { isHiddenTask(it, refs) }.groupBy { notebookDate(it, zone, today) }
    return (homework.keys + byDay.keys).associateWith { date ->
        val items = homework[date].orEmpty()
        val dayRefs = items.filter { it.isHomework }.mapNotNull { it.ref }.toSet()
        val (linked, others) = byDay[date].orEmpty().partition { it.linkedRef in dayRefs }
        fun item(task: Task) = TaskItem(task, changes[task.planId])
        buildList {
            for (work in items) {
                add(work)
                if (work.isHomework) linked.filter { it.linkedRef == work.ref }.forEach { add(item(it)) }
            }
            others.forEach { add(item(it)) }
        }
    }.filterValues { it.isNotEmpty() }.toSortedMap()
}

/** Plan de révision d'un contrôle et ses séances ; un plan sans séance n'existe plus. */
class Revision(val plan: RevisionPlan, val sessions: List<Task>)

fun revisionOf(ref: String, plans: List<RevisionPlan>, tasks: List<Task>): Revision? {
    val plan = plans.find { it.homeworkRef == ref } ?: return null
    return tasks.filter { it.planId == plan.id }.takeIf { it.isNotEmpty() }?.let { Revision(plan, it) }
}

/** Ce que Google Agenda n'a pas encore reçu d'un plan de révision. */
class CalendarGaps(val missing: Int, val outdated: Int, val removals: Int) {
    val text: String
        get() = listOfNotNull(
            count(missing, "séance n’est pas ajoutée", "séances ne sont pas ajoutées"),
            count(outdated, "séance n’est pas à jour", "séances ne sont pas à jour"),
            count(removals, "séance supprimée y est encore", "séances supprimées y sont encore"),
        ).joinToString(", ")

    private fun count(n: Int, one: String, many: String) = if (n == 0) null else "$n ${if (n > 1) many else one}"
}

fun calendarGaps(ref: String, sessions: List<Task>, removals: List<RevisionRemoval>): CalendarGaps? {
    val pending = sessions.filter { it.calendarState == "pending" }
    val removed = removals.count { it.homeworkRef == ref }
    if (pending.isEmpty() && removed == 0) return null
    val (missing, outdated) = pending.partition { it.calendarEventId == null }
    return CalendarGaps(missing.size, outdated.size, removed)
}
