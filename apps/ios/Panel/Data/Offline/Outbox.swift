import Foundation
import Observation

/// Devoirs et tâches cochés hors ligne, gardés par compte puis envoyés au retour de la connexion (`edp/outbox.ts` du
/// site). Seule la dernière valeur de chacun est gardée.
struct Pending: Codable, Equatable, Sendable {
    /// Par école : leurs identifiants peuvent se recouvrir.
    var homework: [String: [Int: Bool]] = [:]
    var tasks: [String: TaskStatus] = [:]

    var count: Int { homework.values.reduce(tasks.count) { $0 + $1.count } }

    func homework(of school: School) -> [Int: Bool] { homework[school.id] ?? [:] }

    mutating func setHomework(_ school: School, _ id: Int, _ done: Bool) {
        homework[school.id, default: [:]][id] = done
    }

    mutating func setTask(_ id: String, _ status: TaskStatus) {
        tasks[id] = status
    }

    /// Retire ce qui a été envoyé, sauf ce qui a changé pendant l'envoi.
    mutating func removeHomework(_ school: School, _ sent: [Int: Bool]) {
        homework[school.id] = homework(of: school).filter { sent[$0.key] != $0.value }
    }

    mutating func removeTask(_ id: String, _ status: TaskStatus) {
        if tasks[id] == status { tasks[id] = nil }
    }

    func apply(_ school: School, _ item: HomeworkItem) -> HomeworkItem {
        guard let done = homework(of: school)[item.id] else { return item }
        var item = item
        item.isDone = done
        return item
    }

    func apply(_ task: PlannerTask) -> PlannerTask {
        guard let status = tasks[task.id], status != task.status else { return task }
        return task.with(status)
    }
}

extension PlannerTask {
    func with(_ status: TaskStatus) -> PlannerTask {
        var task = self
        task.status = status
        task.completedAt = status == .done ? completedAt ?? PanelClock.now().iso : nil
        return task
    }
}

@MainActor
@Observable
final class Outbox {
    private(set) var pending = Pending()

    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private var user: String?

    init(defaults: UserDefaults) {
        self.defaults = defaults
    }

    private func key(_ user: String) -> String { "outbox:\(user)" }

    func setUser(_ id: String?) {
        user = id
        let saved = id.flatMap { defaults.data(forKey: key($0)) }
        pending = saved.flatMap { try? JSONDecoder().decode(Pending.self, from: $0) } ?? Pending()
    }

    func update(_ change: (inout Pending) -> Void) {
        guard let user else { return }
        change(&pending)
        defaults.set(pending.count == 0 ? nil : try? JSONEncoder().encode(pending), forKey: key(user))
    }
}
