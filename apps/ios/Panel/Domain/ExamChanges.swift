import Foundation

/* Contrôle déplacé ou annulé depuis son plan de révision, porté de panel/revision/exam-changes.ts. */

struct Exam: Equatable, Hashable, Sendable {
    let ref: String
    let date: Day
    let subject: String
}

enum ExamChange: Equatable, Hashable, Sendable {
    /// `sure` faux : le contrôle a disparu, un autre de la même matière est prévu.
    case moved(Exam, sure: Bool)
    case cancelled

    var key: String {
        switch self {
        case .moved(let exam, _): "\(exam.ref)@\(exam.date)"
        case .cancelled: "cancelled"
        }
    }

    var badge: String {
        switch self {
        case .moved: "Contrôle déplacé"
        case .cancelled: "Contrôle annulé"
        }
    }

    /// `examDate` : jour du contrôle, quand le texte autour ne le dit pas.
    func text(_ examDate: Day? = nil) -> String {
        let exam = examDate.map { "Le contrôle du \(fmtDayLong($0))" } ?? "Ce contrôle"
        switch self {
        case .cancelled:
            return "\(exam) n’est plus dans votre cahier de texte : il semble annulé."
        case .moved(let next, sure: true):
            return "\(exam) est déplacé au \(fmtDayLong(next.date))."
        case .moved(let next, sure: false):
            return "\(exam) n’est plus dans votre cahier de texte : il semble déplacé au \(fmtDayLong(next.date))."
        }
    }
}

struct UpcomingHomework: Equatable, Sendable {
    let student: Int
    let school: School
    /// Dernier jour couvert : au-delà, un contrôle absent ne veut rien dire.
    let until: Day?
    let items: [HomeworkItem]
}

private func sameSubject(_ left: String, _ right: String) -> Bool {
    left.trimmed.compare(right.trimmed, options: [.caseInsensitive, .diacriticInsensitive], locale: french) == .orderedSame
}

struct FollowedExams: Equatable, Sendable {
    let plans: [RevisionPlan]
    /// Par identifiant de plan.
    let changes: [String: ExamChange]
}

func followExams(_ plans: [RevisionPlan], _ upcoming: UpcomingHomework?, _ today: Day) -> FollowedExams {
    // Aucun devoir du tout : l'école n'a sans doute rien renvoyé, on n'en conclut rien.
    guard let upcoming, !upcoming.items.isEmpty else { return FollowedExams(plans: plans, changes: [:]) }
    let student = upcoming.school == .pronote ? "pronote:\(upcoming.student):" : "\(upcoming.student):"
    var planned = Set(plans.map(\.homeworkRef))
    let day = { (plan: RevisionPlan) in dateOf(plan.examDate) ?? Day(number: -1_000_000) }
    let missing = plans.filter { plan in
        plan.homeworkRef.hasPrefix(student) && day(plan) > today && upcoming.until.map { day(plan) <= $0 } != false &&
            !upcoming.items.contains { $0.ref == plan.homeworkRef }
    }

    func takeExam(_ plan: RevisionPlan, _ suits: (Day) -> Bool) -> Exam? {
        let candidates = upcoming.items.filter { item in
            guard item.isExam, let ref = item.ref, !planned.contains(ref) else { return false }
            return sameSubject(item.subject, plan.subject) && suits(item.date)
        }
        let closest = candidates.min { abs(daysBetween($0.date, day(plan))) < abs(daysBetween($1.date, day(plan))) }
        guard let closest, let ref = closest.ref else { return nil }
        planned.insert(ref)
        return Exam(ref: ref, date: closest.date, subject: closest.subject)
    }

    // Ressaisi pour le même jour (Pronote change l'identifiant avec l'énoncé) : le plan suit, sans rien demander.
    var retyped: [String: String] = [:]
    for plan in missing {
        if let exam = takeExam(plan, { $0 == day(plan) }) { retyped[plan.id] = exam.ref }
    }
    var changes: [String: ExamChange] = [:]
    for plan in plans {
        var change: ExamChange?
        if let same = upcoming.items.first(where: { $0.ref == plan.homeworkRef }), same.date != day(plan) {
            change = .moved(Exam(ref: plan.homeworkRef, date: same.date, subject: same.subject), sure: true)
        } else if missing.contains(plan), retyped[plan.id] == nil {
            change = takeExam(plan) { $0 > today }.map { .moved($0, sure: false) } ?? .cancelled
        }
        if let change, change.key != plan.dismissedChange { changes[plan.id] = change }
    }
    let followed = plans.map { plan in
        guard let ref = retyped[plan.id] else { return plan }
        return RevisionPlan(
            id: plan.id,
            homeworkRef: ref,
            subject: plan.subject,
            examDate: plan.examDate,
            dismissedChange: plan.dismissedChange
        )
    }
    return FollowedExams(plans: followed, changes: changes)
}
