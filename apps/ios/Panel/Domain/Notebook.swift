import Foundation

/* Cahier de textes : devoirs et tâches mélangés, porté de sorters.js et tasks-adapter.ts. */

func homeworkRef(_ student: Int, _ id: Int, _ school: School) -> String {
    school == .pronote ? "pronote:\(student):\(id)" : "\(student):\(id)"
}

struct HomeworkItem: Equatable, Hashable, Identifiable, Sendable {
    let id: Int
    var ref: String?
    var date: Day
    var subject: String
    var subjectCode: String
    var teacher = ""
    var isExam = false
    /// Faux : contenu de séance seul, rien à faire.
    var isHomework = true
    var isDone = false
    var givenOn: Day?
    var content = ""
    var files: [SchoolDocument] = []
    var sessionContent = ""
    var sessionFiles: [SchoolDocument] = []
    /// Énoncé et pièces jointes lus (liste des devoirs à venir : non).
    var isDetailed = false
}

struct TaskItem: Equatable, Hashable, Sendable {
    let task: PlannerTask
    var change: ExamChange?
}

enum NotebookItem: Equatable, Hashable, Identifiable, Sendable {
    case homework(HomeworkItem)
    case task(TaskItem)

    /// « h12 » ou « tabc » : unique dans une journée.
    var id: String {
        switch self {
        case .homework(let item): "h\(item.id)"
        case .task(let item): "t\(item.task.id)"
        }
    }

    var isDone: Bool {
        switch self {
        case .homework(let item): item.isDone
        case .task(let item): item.task.isDone
        }
    }
}

typealias Notebook = [Day: [NotebookItem]]

func homeworkOf(_ summary: HomeworkSummary, _ date: Day, ref: (Int) -> String?) -> HomeworkItem {
    HomeworkItem(
        id: summary.idDevoir,
        ref: ref(summary.idDevoir),
        date: date,
        subject: summary.matiere,
        subjectCode: summary.codeMatiere,
        isExam: summary.interrogation,
        isHomework: summary.aFaire,
        isDone: summary.effectue,
        givenOn: dateOf(summary.donneLe)
    )
}

func homeworkOf(_ subject: DaySubject, _ date: Day, ref: (Int) -> String?) -> HomeworkItem? {
    let body = subject.aFaire
    let session = subject.contenuDeSeance ?? body?.contenuDeSeance
    if body == nil, session == nil { return nil }
    return HomeworkItem(
        id: subject.id,
        ref: ref(subject.id),
        date: date,
        subject: subject.matiere,
        subjectCode: subject.codeMatiere,
        teacher: subject.nomProf,
        isExam: subject.interrogation,
        isHomework: body != nil,
        isDone: body?.effectue ?? false,
        givenOn: body.flatMap { dateOf($0.donneLe) },
        content: body?.contenu ?? "",
        files: body?.documents ?? [],
        sessionContent: session?.contenu ?? "",
        sessionFiles: session?.documents ?? [],
        isDetailed: true
    )
}

/// Jour où la tâche apparaît dans le Cahier de textes.
func notebookDate(_ task: PlannerTask, _ zone: TimeZone, _ today: Day) -> Day {
    // Séance de révision : le jour où elle a lieu, et non celui du contrôle.
    if task.planId != nil, let start = task.scheduledStart { return dayOf(start, zone) }
    if task.linkedRef != nil, let date = task.linkedDate.flatMap(dateOf) { return date }
    if let due = task.dueAt { return dayOf(due, zone) }
    if task.isDone, let completed = task.completedAt { return dayOf(completed, zone) }
    return today
}

/// Jamais affichée : dérivée d'un devoir pour le planifier, ou importée pour un devoir déjà présent.
func isHiddenTask(_ task: PlannerTask, _ homeworkRefs: Set<String>) -> Bool {
    task.source == "ecoledirecte" || task.sourceRef.map(homeworkRefs.contains) == true
}

private func taskOrder(_ left: PlannerTask, _ right: PlannerTask) -> Bool {
    if left.priority.rank != right.priority.rank { return left.priority.rank < right.priority.rank }
    let first = [left.dueAt ?? "9", left.scheduledStart ?? "9", left.createdAt, left.id]
    let second = [right.dueAt ?? "9", right.scheduledStart ?? "9", right.createdAt, right.id]
    return first.lexicographicallyPrecedes(second)
}

/// Devoirs puis tâches de chaque jour ; une tâche liée suit immédiatement son devoir.
func mergeNotebook(
    _ homework: [Day: [HomeworkItem]],
    _ tasks: [PlannerTask],
    _ zone: TimeZone,
    _ today: Day,
    changes: [String: ExamChange] = [:]
) -> Notebook {
    let refs = Set(homework.values.joined().filter(\.isHomework).compactMap(\.ref))
    let shown = tasks.sorted(by: taskOrder).filter { !isHiddenTask($0, refs) }
    let byDay = Dictionary(grouping: shown) { notebookDate($0, zone, today) }
    var notebook: Notebook = [:]
    for date in Set(homework.keys).union(byDay.keys) {
        let items = homework[date] ?? []
        let dayRefs = Set(items.filter(\.isHomework).compactMap(\.ref))
        let dayTasks = byDay[date] ?? []
        let isLinked = { (task: PlannerTask) in task.linkedRef.map(dayRefs.contains) == true }
        let entry = { (task: PlannerTask) in
            NotebookItem.task(TaskItem(task: task, change: task.planId.flatMap { changes[$0] }))
        }
        var merged: [NotebookItem] = []
        for work in items {
            merged.append(.homework(work))
            if work.isHomework, let ref = work.ref { merged += dayTasks.filter { $0.linkedRef == ref }.map(entry) }
        }
        merged += dayTasks.filter { !isLinked($0) }.map(entry)
        if !merged.isEmpty { notebook[date] = merged }
    }
    return notebook
}

/// Plan de révision d'un contrôle et ses séances ; un plan sans séance n'existe plus.
struct Revision: Equatable, Hashable, Sendable {
    let plan: RevisionPlan
    let sessions: [PlannerTask]
}

func revisionOf(_ ref: String, _ plans: [RevisionPlan], _ tasks: [PlannerTask]) -> Revision? {
    guard let plan = plans.first(where: { $0.homeworkRef == ref }) else { return nil }
    let sessions = tasks.filter { $0.planId == plan.id }
    return sessions.isEmpty ? nil : Revision(plan: plan, sessions: sessions)
}

/// Ce que Google Agenda n'a pas encore reçu d'un plan de révision.
struct CalendarGaps: Equatable, Sendable {
    let missing: Int
    let outdated: Int
    let removals: Int

    var text: String {
        [
            count(missing, "séance n’est pas ajoutée", "séances ne sont pas ajoutées"),
            count(outdated, "séance n’est pas à jour", "séances ne sont pas à jour"),
            count(removals, "séance supprimée y est encore", "séances supprimées y sont encore"),
        ].compactMap(\.self).joined(separator: ", ")
    }

    private func count(_ number: Int, _ one: String, _ many: String) -> String? {
        number == 0 ? nil : "\(number) \(number > 1 ? many : one)"
    }
}

func calendarGaps(_ ref: String, _ sessions: [PlannerTask], _ removals: [RevisionRemoval]) -> CalendarGaps? {
    let pending = sessions.filter { $0.calendarState == "pending" }
    let removed = removals.count { $0.homeworkRef == ref }
    if pending.isEmpty, removed == 0 { return nil }
    let missing = pending.count { $0.calendarEventId == nil }
    return CalendarGaps(missing: missing, outdated: pending.count - missing, removals: removed)
}
