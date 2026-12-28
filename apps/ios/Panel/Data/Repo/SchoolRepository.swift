import Foundation

/// Notes lues, et l'erreur de l'école si ce sont celles de la dernière synchronisation.
struct LoadedGrades: Sendable {
    let raw: RawGrades
    let staleBecause: ApiError?
}

/// Données scolaires : École Directe et Pronote ont les mêmes adresses et le même format.
@MainActor
final class SchoolRepository {
    private let api: PanelApi
    private let integrations: IntegrationsRepository

    /// Dernières périodes connues, pour ranger les notes synchronisées.
    private var periods: [PeriodInfo] = []

    init(api: PanelApi, integrations: IntegrationsRepository) {
        self.api = api
        self.integrations = integrations
    }

    var source: School { integrations.value.source }
    private var base: String { "/api/\(source.id)" }

    /// Une session d'école expirée ouvre la reconnexion.
    private func guarded<Value: Sendable>(_ run: () async throws -> Value) async throws -> Value {
        do {
            return try await run()
        } catch let error as ApiError where error.isSchoolReauth {
            integrations.markReauth()
            throw error
        }
    }

    // MARK: - Notes

    func grades() async throws -> LoadedGrades {
        do {
            let live: RawGrades = try await guarded { try await api.get("\(base)/notes") }
            periods = periodsOf(live)
            return LoadedGrades(raw: live, staleBecause: nil)
        } catch let error as ApiError where !error.isSchoolReauth {
            let stored: StoredGrades = try await guarded { try await api.get("\(base)/grades") }
            return LoadedGrades(raw: rawFromStored(stored.grades, periods: periods), staleBecause: error)
        }
    }

    func goals(_ student: Int) async throws -> [GradeGoal] {
        try await api.get("\(base)/goals/\(student)", as: GradeGoals.self).goals
    }

    func saveGoal(_ student: Int, _ goal: GradeGoal) async throws {
        var body: [String: JSON] = [
            "period": .string(goal.period),
            "subject": .string(goal.subject),
            "target": .double(goal.target),
            "coef": .double(goal.coef),
        ]
        if let tests = goal.tests { body["tests"] = .int(tests) }
        try await api.put("\(base)/goals/\(student)", .object(body))
    }

    func deleteGoal(_ student: Int, period: String, subject: String) async throws {
        try await api.delete("\(base)/goals/\(student)\(query(["period": period, "subject": subject]))")
    }

    // MARK: - Cahier de textes et emploi du temps

    func homework() async throws -> Read<HomeworkList> {
        try await guarded { try await api.read("\(base)/homework") }
    }

    func homeworkDay(_ date: Day) async throws -> HomeworkDay {
        try await guarded { try await api.get("\(base)/homework/\(date)") }
    }

    /// Par paquets : l'API en accepte vingt à la fois.
    func setHomeworkDone(_ changes: [Int: Bool], to school: School? = nil) async throws {
        let path = "/api/\((school ?? source).id)/homework/done"
        let all = changes.sorted { $0.key < $1.key }
        try await guarded {
            for start in stride(from: 0, to: all.count, by: 20) {
                let batch = all[start..<min(start + 20, all.count)]
                try await api.put(path, [
                    "done": .array(batch.filter { $0.value }.map { .int($0.key) }),
                    "notDone": .array(batch.filter { !$0.value }.map { .int($0.key) }),
                ])
            }
        }
    }

    /// Tâche dérivée d'un devoir, créée au besoin : elle porte son créneau dans Google Agenda.
    func derivedTask(_ id: Int, _ date: Day, _ subject: String) async throws -> PlannerTask {
        try await guarded {
            try await api.post(
                "\(base)/homework/\(id)/task",
                ["date": .string("\(date)"), "subject": .string(subject)],
                as: TaskResult.self
            ).task
        }
    }

    func courses(_ start: Day, _ end: Day) async throws -> [Course] {
        try await guarded {
            try await api.get("\(base)/timetable/courses\(query(["start": start, "end": end]))", as: Courses.self).courses
        }
    }

    // MARK: - Vie scolaire et documents

    func schoolLife() async throws -> SchoolLife {
        try await guarded { try await api.get("\(base)/schoollife") }
    }

    func documents(year: String? = nil) async throws -> SchoolDocuments {
        try await guarded { try await api.get("\(base)/documents\(query(["year": year]))") }
    }

    func filePath(_ file: SchoolDocument, homework: Int? = nil) -> String {
        "\(base)/files/\(encode(file.type))/\(encode(file.id))\(query(["idDevoir": homework, "name": file.libelle]))"
    }

    func sync() async throws -> SchoolSync {
        try await guarded { try await api.post("\(base)/sync") }
    }

    // MARK: - Messagerie

    func messages(_ folder: String, classeur: Int = 0) async throws -> SchoolMessages {
        try await guarded { try await api.get("\(base)/messages\(query(["folder": folder, "classeur": classeur]))") }
    }

    func message(_ id: Int, sent: Bool) async throws -> SchoolMessage {
        try await guarded {
            try await api.get("\(base)/messages/\(id)\(query(["mode": sent ? "expediteur" : "destinataire"]))")
        }
    }

    /// `action` : unread, archive, unarchive ou delete.
    func changeMessages(_ action: String, _ ids: [Int]) async throws {
        try await guarded { try await api.post("\(base)/messages/\(action)", ["ids": .array(ids.map(JSON.int))]) }
    }

    func moveMessages(_ ids: [Int], to folder: Int) async throws {
        try await guarded {
            try await api.post("\(base)/messages/move", ["ids": .array(ids.map(JSON.int)), "folderId": .int(folder)])
        }
    }

    func createFolder(_ name: String) async throws -> MessageFolder {
        try await guarded {
            try await api.post("\(base)/folders", ["name": .string(name)], as: CreatedFolder.self).folder
        }
    }

    func renameFolder(_ id: Int, _ name: String) async throws {
        try await guarded { try await api.patch("\(base)/folders/\(id)", ["name": .string(name)]) }
    }

    func deleteFolder(_ id: Int) async throws {
        try await guarded { try await api.delete("\(base)/folders/\(id)") }
    }

    func recipients() async throws -> [Recipient] {
        try await guarded { try await api.get("\(base)/messages/recipients", as: Recipients.self).recipients }
    }

    func sendMessage(to recipients: [Recipient], subject: String, body: String) async throws {
        let list = recipients.map { JSON.object(["type": .string($0.type), "id": .int($0.id)]) }
        try await guarded {
            try await api.post(
                "\(base)/messages/send",
                ["recipients": .array(list), "subject": .string(subject), "body": .string(body)]
            )
        }
    }
}
