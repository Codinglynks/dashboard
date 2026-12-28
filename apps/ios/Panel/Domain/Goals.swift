import Foundation

/* Objectif de moyenne d'une matière, porté de apps/web/src/edp/grade-goals.ts. */

enum GoalResult: Equatable, Hashable, Sendable {
    /// Note minimale à obtenir, sur 20.
    case needed(Double)
    case reached
    case impossible
    /// Moyenne incalculable.
    case unknown
}

struct GoalPlan: Equatable, Hashable, Sendable {
    let result: GoalResult
    let tests: Int
}

private let bestGrade = 20
private let maxAutoTests = 10

private func upcoming(_ value: Double, _ coef: Double) -> Grade {
    Grade(id: "", name: "", subjectKey: "", subjectName: "", value: value, coef: coef)
}

func goalResult(_ grades: [Grade], target: Double, coef: Double) -> GoalResult {
    func averageWith(_ hundredths: Int) -> Double? { averageOf(grades + [upcoming(Double(hundredths) / 100, coef)]) }
    if let current = averageOf(grades), current >= target { return .reached }
    guard let best = averageWith(bestGrade * 100) else { return .unknown }
    if best < target { return .impossible }
    var low = 0
    var high = bestGrade * 100
    while low < high {
        let middle = (low + high) / 2
        if (averageWith(middle) ?? 0) >= target { high = middle } else { low = middle + 1 }
    }
    // La moyenne affichée est arrondie : 15,99 suffirait à passer de 14 à 15. La note exacte (16) est annoncée.
    let exact = exactGrade(grades, target: target, coef: coef)
    return .needed(min(Double(bestGrade), max(Double(high) / 100, exact)))
}

/// Répartit l'objectif sur plusieurs contrôles quand un seul ne suffit pas, ou demanderait plus que `maxGrade`.
func planGoal(_ grades: [Grade], target: Double, coef: Double, tests: Int?, maxGrade: Double) -> GoalPlan {
    func plan(_ count: Int) -> GoalPlan {
        GoalPlan(result: goalResult(grades, target: target, coef: coef * Double(count)), tests: count)
    }
    if let tests, tests > 0 { return plan(tests) }
    let limit = target < maxGrade ? maxGrade : Double(bestGrade)
    var current = plan(1)
    while current.tests < maxAutoTests, isTooHard(current.result, limit: limit) { current = plan(current.tests + 1) }
    return current
}

private func isTooHard(_ result: GoalResult, limit: Double) -> Bool {
    switch result {
    case .needed(let value): value > limit
    case .impossible: true
    case .reached, .unknown: false
    }
}

private func exactGrade(_ grades: [Grade], target: Double, coef: Double) -> Double {
    var sum = 0.0
    var coefs = 0.0
    for grade in grades where grade.isSignificant {
        guard let value = grade.value else { continue }
        sum += value * 20 / grade.scale * grade.coef
        coefs += grade.coef
    }
    let needed = (target * (coefs + coef) - sum) / coef
    // Marge pour les erreurs de calcul flottant : 16,000000001 reste 16.
    return (needed * 100 - 1e-6).rounded(.up) / 100
}

/// Matière d'un objectif : son nom, connu aussi des notes synchronisées ; le code départage deux homonymes.
func goalSubject(_ subjects: [Subject], _ key: String) -> String {
    let name = subjectCode(subjects[key]?.name ?? "").nonEmpty ?? key
    let homonym = subjects.contains { $0.key != key && !$0.isCategory && subjectCode($0.name) == name }
    return homonym ? "\(name):\(key)" : name
}

/// Période d'un objectif, avec son année scolaire (d'août à juillet) : `A001` revient chaque année.
func goalPeriod(_ start: Day, _ key: String) -> String { "\(start.month < 8 ? start.year - 1 : start.year):\(key)" }

/// Moyenne visée proposée d'office : l'entier au-dessus de la moyenne actuelle.
func suggestedTarget(_ average: Double?) -> Double { min(20, (average ?? 11).rounded(.down) + 1) }
