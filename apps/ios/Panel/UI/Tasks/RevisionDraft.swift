import Foundation
import Observation

/// Contrôle à réviser et son plan, tels qu'ils sont connus à l'instant.
struct RevisionContext: Equatable {
    struct Key: Hashable {
        let plan: String?
        let change: String?
    }

    /// À sa nouvelle date s'il a été déplacé.
    let exam: Exam
    let revision: Revision?
    /// Contrôle déplacé depuis la création du plan.
    let change: ExamChange?

    var key: Key { Key(plan: revision?.plan.id, change: change?.key) }

    @MainActor
    init(_ exam: Exam, _ state: PlannerState) {
        revision = revisionOf(exam.ref, state.followed.plans, state.tasks ?? [])
        let change = revision.flatMap { state.followed.changes[$0.plan.id] }
        if case .moved(let moved, _) = change {
            self.exam = moved
            self.change = change
        } else {
            self.exam = exam
            self.change = nil
        }
    }
}

/// Séances en cours de réglage : rien n'est enregistré avant « Valider ».
@MainActor
@Observable
final class RevisionDraft {
    let saving = FormAction()
    let search = FormAction()

    private(set) var rows: [SessionRow]
    private(set) var shortage: Shortage?
    private(set) var count: Int
    private(set) var minutes: Int

    @ObservationIgnored private let examDate: Day

    init(_ context: RevisionContext, _ availability: RevisionAvailability, today: Day) {
        let date = context.exam.date
        let now = PanelClock.millis()
        let start: Arrangement
        if let revision = context.revision {
            let saved = rowsOfPlan(revision.sessions, zoneOf(availability.timezone))
            if context.change != nil, daysBetween(today, date) >= 1 {
                start = adapt(saved, date, availability, now: now)
            } else {
                start = Arrangement(rows: saved, wanted: saved.count, shortage: nil)
            }
        } else {
            start = arrange([], date, availability, now: now)
        }
        examDate = date
        rows = start.rows
        shortage = start.shortage
        count = start.wanted
        minutes = start.rows.first { !$0.isDone }?.minutes ?? revisionDefaultMinutes
    }

    var toDo: [SessionRow] { rows.filter { !$0.isDone } }

    var doneCount: Int { rows.count { $0.isDone } }

    /// Autre nombre ou autre durée : les séances qui n'ont pas été réglées à la main sont replacées.
    func settle(count: Int, minutes: Int, _ availability: RevisionAvailability) {
        let next = arrange(
            rows, examDate, availability, now: PanelClock.millis(), count: count, minutes: minutes
        )
        self.count = count
        self.minutes = minutes
        rows = next.rows
        shortage = next.shortage
    }

    func move(_ key: String, to date: Day? = nil, at time: ClockTime? = nil) {
        guard let index = rows.firstIndex(where: { $0.key == key }) else { return }
        saving.error = nil
        if let date { rows[index].date = date }
        if let time { rows[index].time = time }
        rows[index].kept = true
        shortage = nil
    }

    func setObjective(_ key: String, _ text: String) {
        guard let index = rows.firstIndex(where: { $0.key == key }) else { return }
        rows[index].objective = text
    }

    func remove(_ key: String) {
        saving.error = nil
        rows.removeAll { $0.key == key }
        for index in rows.indices { rows[index].kept = true }
        shortage = nil
        count = rows.count
    }

    /// Les séances ont pu changer pendant la réponse : chaque objectif va à la sienne.
    func apply(_ objectives: [String?], to sessions: [SessionRow]) {
        for (session, objective) in zip(sessions, objectives) {
            if let objective { setObjective(session.key, objective) }
        }
    }

    /// Motif de refus de chaque séance concernée.
    func problems(_ availability: RevisionAvailability, planDate: Day?) -> [String: String] {
        let now = PanelClock.millis()
        var problems: [String: String] = [:]
        for row in rows {
            problems[row.key] = rowProblem(row, rows, examDate, planDate: planDate, availability, now: now)
        }
        return problems
    }
}
