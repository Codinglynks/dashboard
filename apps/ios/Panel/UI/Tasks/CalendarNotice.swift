import SwiftUI

/// Ce que Google Agenda n'a pas reçu d'un plan de révision, en phrases.
private struct CalendarReport {
    let revision: Revision?
    let gaps: CalendarGaps?
    /// Plan créé sans Google Agenda : il n'y va que si on le demande.
    let isAbsent: Bool
    let text: String

    var canSend: Bool { gaps != nil || isAbsent }

    @MainActor
    init(_ exam: Exam, _ state: PlannerState, canPlan: Bool) {
        let revision = revisionOf(exam.ref, state.followed.plans, state.tasks ?? [])
        let sessions = revision?.sessions ?? []
        let gaps = calendarGaps(exam.ref, sessions, state.removals)
        let isAbsent = canPlan && sessions.contains { !$0.isDone } && sessions.allSatisfy { $0.calendarState == nil }
        let pending = sessions.filter { $0.calendarState == "pending" }
        let missing = pending.filter { $0.calendarEventId == nil }.compactMap(\.scheduledStart)
        let outdated = pending.filter { $0.calendarEventId != nil }.compactMap(\.scheduledStart)
        let removed = state.removals.filter { $0.homeworkRef == exam.ref }.map(\.start)

        func dates(_ starts: [String]) -> String {
            starts.map { fmtDateTime($0, state.zone) }.joined(separator: " ; ") + "."
        }

        var lines: [String] = []
        if gaps == nil { lines.append(isAbsent ? "Ce plan n’est pas dans Google Agenda." : "Tout est à jour.") }
        if !missing.isEmpty {
            let added = CalendarReport.added(sessions.count - missing.count, of: sessions.count)
            lines.append("\(added) Il manque : \(dates(missing))")
        }
        if !outdated.isEmpty { lines.append("Google Agenda n’est pas à jour pour : \(dates(outdated))") }
        if !removed.isEmpty {
            let plural = removed.count > 1 ? "s" : ""
            lines.append("Supprimée\(plural), mais encore dans Google Agenda : \(dates(removed))")
        }
        self.revision = revision
        self.gaps = gaps
        self.isAbsent = isAbsent
        text = lines.joined(separator: "\n")
    }

    private static func added(_ count: Int, of total: Int) -> String {
        if count == 0 { return "Aucune séance ajoutée à Google Agenda." }
        let plural = count > 1 ? "s" : ""
        return "\(count) séance\(plural) sur \(total) ajoutée\(plural) à Google Agenda."
    }
}

/// Séances que Google Agenda n'a pas reçues, et « Réessayer » : une section de liste.
struct CalendarNotice: View {
    @Environment(AppContainer.self) private var container
    @Environment(\.linked) private var linked
    @State private var action = FormAction()
    private let exam: Exam
    private let error: String?
    /// Feuille à part, fermée quand tout est passé.
    private let onDone: (() -> Void)?

    init(_ exam: Exam, error: String? = nil, onDone: (() -> Void)? = nil) {
        self.exam = exam
        self.error = error
        self.onDone = onDone
    }

    var body: some View {
        let report = CalendarReport(exam, container.planner.state, canPlan: linked.google.canPlan)
        if report.canSend || onDone != nil {
            Section {
                Notice(
                    report.text, tone: report.gaps == nil ? .info : .warning, icon: "calendar", action: button(report)
                ) { send(report) }
                if report.gaps != nil { FormError(action.error ?? error) }
            }
        }
    }

    private func button(_ report: CalendarReport) -> String? {
        if !report.canSend || action.isBusy { return nil }
        return report.gaps == nil ? "Ajouter" : "Réessayer"
    }

    private func send(_ report: CalendarReport) {
        action.run {
            if let plan = report.revision?.plan {
                if let failure = try await container.planner.sendRevision(plan.id) {
                    throw ApiError(status: 409, code: "calendar", message: failure)
                }
            } else {
                await container.planner.syncRevisions(force: true)
            }
            onDone?()
        }
    }
}
