import Foundation
import Observation

/// Champs de l'éditeur de tâche.
struct TaskDraft: Equatable, Sendable {
    var title: String
    var description: String?
    var estimatedMinutes: Int?
    var priority = Priority.normal
    var dueAt: String?
    var linkedTo: Exam?
}

/// Tâches, devoirs et plans tels que l'API les a donnés.
struct PlannerData: Equatable, Sendable {
    /// Nil avant le premier chargement.
    var tasks: [PlannerTask]?
    var plans: [RevisionPlan] = []
    /// Séances supprimées dans Panel, mais encore dans Google Agenda.
    var removals: [RevisionRemoval] = []
    var homework: [Day: [HomeworkItem]] = [:]
    var homeworkLoaded = false
    var zone = defaultZone
    var upcoming: UpcomingHomework?
}

/// Ce que les écrans affichent : ces données, avec ce qui a été coché hors ligne. Les calculs ne sont faits qu'une fois.
@MainActor
final class PlannerState {
    let data: PlannerData
    let today: Day

    private(set) lazy var followed = followExams(data.plans, data.upcoming, today)
    private(set) lazy var notebook = mergeNotebook(data.homework, data.tasks ?? [], data.zone, today, changes: followed.changes)

    init(_ data: PlannerData, today: Day) {
        self.data = data
        self.today = today
    }

    var tasks: [PlannerTask]? { data.tasks }
    var plans: [RevisionPlan] { data.plans }
    var removals: [RevisionRemoval] { data.removals }
    var homework: [Day: [HomeworkItem]] { data.homework }
    var homeworkLoaded: Bool { data.homeworkLoaded }
    var zone: TimeZone { data.zone }

    func homework(_ ref: String?) -> HomeworkItem? {
        guard let ref else { return nil }
        return data.homework.values.joined().first { $0.ref == ref }
    }
}

/// Tâches, devoirs et plans de révision, partagés par l'accueil, le cahier de textes et l'agenda.
@MainActor
@Observable
final class PlannerRepository {
    private static let pronoteHomeworkDays = 28

    private struct Key: Equatable {
        let version: Int
        let pending: Pending
        let source: School
        let today: Day
    }

    private var data = PlannerData() {
        didSet { version += 1 }
    }

    private var version = 0

    @ObservationIgnored private var computed: (key: Key, state: PlannerState)?
    @ObservationIgnored private var flushing = false
    @ObservationIgnored private let api: PanelApi
    @ObservationIgnored private let school: SchoolRepository
    @ObservationIgnored private let integrations: IntegrationsRepository
    @ObservationIgnored private let outbox: Outbox

    init(
        api: PanelApi, school: SchoolRepository, integrations: IntegrationsRepository, outbox: Outbox, connectivity: Connectivity
    ) {
        self.api = api
        self.school = school
        self.integrations = integrations
        self.outbox = outbox
        connectivity.onBackOnline = { [weak self] in
            Task { await self?.flush() }
        }
    }

    var state: PlannerState {
        let key = Key(
            version: version, pending: outbox.pending, source: integrations.value.source, today: PanelClock.today(data.zone)
        )
        if let computed, computed.key == key { return computed.state }
        var shown = data
        if key.pending.count > 0 {
            shown.tasks = shown.tasks?.map { key.pending.apply($0) }
            shown.homework = shown.homework.mapValues { items in items.map { key.pending.apply(key.source, $0) } }
        }
        let state = PlannerState(shown, today: key.today)
        computed = (key, state)
        return state
    }

    func reset() {
        data = PlannerData()
    }

    /// Autre élève ou autre école : ses devoirs remplacent les précédents.
    func forgetHomework() {
        var next = data
        next.homework = [:]
        next.homeworkLoaded = false
        next.upcoming = nil
        data = next
    }

    // MARK: - Lecture

    func loadTasks() async throws {
        let response: TasksResponse = try await api.get("/api/tasks")
        var next = data
        next.tasks = response.tasks
        next.plans = response.revisionPlans
        next.removals = response.revisionRemovals
        data = next
    }

    func loadZone() async throws {
        let settings: TimeSettings = try await api.get("/api/settings")
        setZone(zoneOf(settings.timezone))
    }

    func setZone(_ zone: TimeZone) {
        if data.zone != zone { data.zone = zone }
    }

    private func refs() -> (Int) -> String? {
        let linked = integrations.value
        guard let student = linked.school.selectedStudentId else { return { _ in nil } }
        return { homeworkRef(student, $0, linked.source) }
    }

    func loadHomework() async throws {
        let linked = integrations.value
        guard linked.schoolReady, let student = linked.school.selectedStudentId else { return }
        let refs = refs()
        let read = try await school.homework()
        var days: [Day: [HomeworkItem]] = [:]
        for (day, items) in read.value.days {
            guard let date = dateOf(day) else { continue }
            days[date] = items.map { homeworkOf($0, date, ref: refs) }
        }
        var next = data
        for (date, items) in days {
            // Un jour déjà lu en détail garde son énoncé ; l'état « effectué » vient de la liste, plus récente.
            let known = (data.homework[date] ?? []).filter(\.isDetailed)
            guard !known.isEmpty else {
                next.homework[date] = items
                continue
            }
            let listed = Dictionary(items.map { ($0.id, $0) }) { _, last in last }
            next.homework[date] = known.map { item in
                var item = item
                if let done = listed[item.id]?.isDone { item.isDone = done }
                return item
            } + items.filter { item in !known.contains { $0.id == item.id } }
        }
        next.homeworkLoaded = true
        // Liste complète et à jour : un contrôle absent a bien disparu.
        if !read.saved, read.value.complete {
            next.upcoming = UpcomingHomework(
                student: student,
                school: linked.source,
                until: linked.source == .pronote ? PanelClock.today(data.zone) + Self.pronoteHomeworkDays : nil,
                items: days.sorted { $0.key < $1.key }.flatMap(\.value)
            )
        }
        data = next
    }

    /// Énoncés, pièces jointes et contenu des séances d'un jour.
    @discardableResult
    func loadDay(_ date: Day, force: Bool = false) async throws -> [HomeworkItem] {
        let known = data.homework[date] ?? []
        guard integrations.value.schoolReady else { return known }
        if !force, !known.isEmpty, known.allSatisfy(\.isDetailed) { return known }
        let refs = refs()
        let items = try await school.homeworkDay(date).matieres.compactMap { homeworkOf($0, date, ref: refs) }
        data.homework[date] = items
        return items
    }

    // MARK: - Cocher

    func setDone(_ item: HomeworkItem, _ done: Bool) async throws {
        let source = school.source
        let before = data.homework[item.date]?.first { $0.id == item.id }?.isDone ?? !done
        setHomework(item.id, on: item.date, done)
        do {
            try await school.setHomeworkDone([item.id: done])
        } catch let error as ApiError where error.isOffline {
            outbox.update { $0.setHomework(source, item.id, done) }
        } catch {
            setHomework(item.id, on: item.date, before)
            throw error
        }
    }

    private func setHomework(_ id: Int, on date: Day, _ done: Bool) {
        guard let index = data.homework[date]?.firstIndex(where: { $0.id == id }) else { return }
        data.homework[date]?[index].isDone = done
    }

    func setDone(_ task: PlannerTask, _ done: Bool) async throws {
        let status: TaskStatus = done ? .done : .todo
        apply(task.with(status))
        do {
            try await apply(patchTask(task.id, ["status": .string(status.rawValue)]))
        } catch let error as ApiError where error.isOffline {
            outbox.update { $0.setTask(task.id, status) }
        } catch {
            apply(task)
            throw error
        }
    }

    /// Envoie ce qui a été coché hors ligne. Refusé par le serveur : abandonné ; pas parti : gardé.
    func flush() async {
        guard !flushing, outbox.pending.count > 0 else { return }
        flushing = true
        defer { flushing = false }
        let pending = outbox.pending
        var sent = false
        let source = school.source
        let homework = pending.homework(of: source)
        if !homework.isEmpty {
            do {
                try await school.setHomeworkDone(homework, to: source)
                sent = true
            } catch {
                guard let error = error as? ApiError, !error.isOffline else { return }
            }
            for (date, items) in data.homework {
                for item in items {
                    if let done = homework[item.id] { setHomework(item.id, on: date, done) }
                }
            }
            outbox.update { $0.removeHomework(source, homework) }
        }
        for (id, status) in pending.tasks.sorted(by: { $0.key < $1.key }) {
            do {
                try await apply(patchTask(id, ["status": .string(status.rawValue)]))
                sent = true
            } catch {
                guard let error = error as? ApiError, !error.isOffline else { return }
            }
            outbox.update { $0.removeTask(id, status) }
        }
        if sent { await quietly { try await self.loadTasks() } }
    }

    // MARK: - Tâches

    func apply(_ task: PlannerTask) {
        var tasks = data.tasks ?? []
        if let index = tasks.firstIndex(where: { $0.id == task.id }) { tasks[index] = task } else { tasks.append(task) }
        data.tasks = tasks
    }

    private func patchTask(_ id: String, _ patch: JSON) async throws -> PlannerTask {
        try await api.patch("/api/tasks/\(encode(id))", patch, as: TaskResult.self).task
    }

    private func body(_ draft: TaskDraft, withLink: Bool) -> JSON {
        var body: [String: JSON] = [
            "title": .string(draft.title.trimmed),
            "description": JSON(draft.description?.trimmed.nonEmpty),
            "estimatedMinutes": JSON(draft.estimatedMinutes),
            "priority": .string(draft.priority.rawValue),
            "dueAt": JSON(draft.dueAt),
        ]
        if withLink, let exam = draft.linkedTo {
            body["linkedRef"] = .string(exam.ref)
            body["linkedDate"] = .string("\(exam.date)")
            body["linkedSubject"] = .string(exam.subject)
        }
        return .object(body)
    }

    @discardableResult
    func createTask(_ draft: TaskDraft) async throws -> PlannerTask {
        let task = try await api.post("/api/tasks", body(draft, withLink: true), as: TaskResult.self).task
        apply(task)
        return task
    }

    @discardableResult
    func updateTask(_ id: String, _ draft: TaskDraft) async throws -> PlannerTask {
        let task = try await patchTask(id, body(draft, withLink: false))
        apply(task)
        return task
    }

    @discardableResult
    func deleteTask(_ task: PlannerTask) async throws -> RevisionCalendar {
        let result: RevisionCalendar = try await api.delete("/api/tasks/\(encode(task.id))")
        var next = data
        let tasks = (next.tasks ?? []).filter { $0.id != task.id }
        next.tasks = tasks
        next.plans.removeAll { plan in plan.id == task.planId && !tasks.contains { $0.planId == plan.id } }
        if task.calendarState != nil { next.removals = result.removals }
        data = next
        return result
    }

    /// Tâche qui porte le créneau d'un devoir.
    func derivedTask(_ item: HomeworkItem) async throws -> PlannerTask {
        let task = try await school.derivedTask(item.id, item.date, item.subject)
        apply(task)
        return task
    }

    @discardableResult
    func schedule(_ taskId: String, start: String, end: String) async throws -> PlannerTask {
        let body: JSON = ["taskId": .string(taskId), "start": .string(start), "end": .string(end)]
        let task = try await api.post("/api/calendar/schedule", body, as: TaskResult.self).task
        apply(task)
        return task
    }

    /// Retire l'événement Google Agenda ; la tâche reste ouverte.
    func unschedule(_ taskId: String) async throws {
        try await api.delete("/api/calendar/schedule/\(encode(taskId))")
        try await loadTasks()
    }

    // MARK: - Révisions

    func availability(_ examDate: Day, planId: String?, google: Bool) async throws -> RevisionAvailability {
        try await api.get(
            "/api/revision/availability\(query(["examDate": examDate, "google": google ? 1 : 0, "planId": planId]))"
        )
    }

    func objectives(_ exam: Exam, statement: String, sessions: [SessionRow]) async throws -> [String?] {
        let list = sessions.map { row in
            JSON.object(["daysBefore": .int(max(0, daysBetween(row.date, exam.date))), "minutes": .int(row.minutes)])
        }
        let body: JSON = ["subject": .string(exam.subject), "statement": .string(statement), "sessions": .array(list)]
        return try await api.post("/api/revision/objectives", body, as: RevisionObjectives.self).objectives
    }

    func saveRevision(_ plan: RevisionPlan?, _ exam: Exam, _ rows: [SessionRow], google: Bool) async throws -> RevisionResult {
        let zone = data.zone
        let sessions = rows.filter { !$0.isDone }.map { row in
            var session: [String: JSON] = [
                "start": .string(row.slot(zone).start),
                "minutes": .int(row.minutes),
                "objective": JSON(row.objective?.trimmed.nonEmpty),
            ]
            if plan != nil, let task = row.task { session["id"] = .string(task.id) }
            return JSON.object(session)
        }
        let input: JSON = [
            "homeworkRef": .string(exam.ref),
            "subject": .string(exam.subject),
            "examDate": .string("\(exam.date)"),
            "google": .bool(google),
            "sessions": .array(sessions),
        ]
        let result: RevisionResult = if let plan {
            try await api.put("/api/revision/plans/\(encode(plan.id))", input)
        } else {
            try await api.post("/api/revision/plans", input)
        }
        applyRevision(result)
        return result
    }

    private func applyRevision(_ result: RevisionResult) {
        var next = data
        next.removals = result.removals
        if let plan = result.plan {
            next.plans = next.plans.filter { $0.id != plan.id } + [plan]
            next.tasks = (next.tasks ?? []).filter { $0.planId != plan.id } + result.tasks
        }
        data = next
    }

    func deleteRevision(_ plan: RevisionPlan) async throws -> RevisionCalendar {
        let result: RevisionCalendar = try await api.delete("/api/revision/plans/\(encode(plan.id))")
        var next = data
        next.plans.removeAll { $0.id == plan.id }
        next.tasks?.removeAll { $0.planId == plan.id }
        next.removals = result.removals
        data = next
        return result
    }

    /// Garde le plan tel quel : ce changement du contrôle n'est plus signalé.
    func keepRevision(_ plan: RevisionPlan, _ change: ExamChange) async throws {
        let body: JSON = ["dismissedChange": .string(change.key)]
        let saved = try await api.patch("/api/revision/plans/\(encode(plan.id))", body, as: RevisionPlanResult.self).plan
        if let index = data.plans.firstIndex(where: { $0.id == saved.id }) { data.plans[index] = saved }
    }

    /// Ajoute le plan à Google Agenda, ou envoie ce qui manque ; renvoie l'erreur éventuelle de Google.
    func sendRevision(_ planId: String) async throws -> String? {
        let result: RevisionResult = try await api.post("/api/revision/plans/\(encode(planId))/sync")
        applyRevision(result)
        return result.calendarError
    }

    @discardableResult
    func moveSession(_ id: String, start: String, minutes: Int) async throws -> PlannerTask {
        let body: JSON = ["start": .string(start), "minutes": .int(minutes)]
        let task = try await api.patch("/api/revision/sessions/\(encode(id))", body, as: TaskResult.self).task
        apply(task)
        return task
    }

    /// Reprend les changements faits dans Google Agenda ; il n'est jamais lu si aucune séance n'y figure.
    func syncRevisions(force: Bool = false) async {
        if data.removals.isEmpty, !(data.tasks ?? []).contains(where: { $0.calendarState != nil }) { return }
        await quietly {
            let result: RevisionSync = try await self.api.post("/api/revision/sync", ["force": .bool(force)])
            if result.changed { try await self.loadTasks() }
        }
    }
}

/// Travail de fond : un échec n'intéresse pas l'utilisateur, il sera refait.
@MainActor
func quietly(_ run: () async throws -> Void) async {
    do {
        try await run()
    } catch {
        // Voir ci-dessus.
    }
}
