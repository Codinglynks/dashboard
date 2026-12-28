import Foundation

/// Précharge ce qui s'ouvre hors ligne, porté de panel/offline/warmup.ts : une lecture à la fois, sans gêner la page
/// affichée. Chaque réponse est enregistrée par le client de l'API ; une page indisponible n'arrête pas les suivantes.
extension AppContainer {
    /// Dure tant que le compte est ouvert : à lancer dans une tâche liée à l'écran.
    func warmUp(_ user: String) async throws {
        try await Task.sleep(for: .seconds(8))
        while true {
            let now = Date().millis
            if warmupDue(preferences.lastWarmup(user), now), !connectivity.state.offline {
                preferences.setLastWarmup(user, now)
                try await warmUpOnce()
            }
            try await Task.sleep(for: .milliseconds(warmupInterval))
        }
    }

    private func warmUpOnce() async throws {
        let today = Date().day(in: planner.state.zone)
        let linked = integrations.value
        let weeks = warmupWeeks(today)
        let isReady = linked.schoolReady
        typealias Step = () async throws -> Void
        let read = { (path: String) -> Step in { try await self.api.warm(path) } }

        var steps: [Step] = ["/api/settings", "/api/dashboard/today", "/api/tasks", "/api/account"].map(read)
        steps += weeks.map { read("/api/dashboard/week?start=\($0)") }
        if linked.google.hasGmail, !linked.google.needsReauth { steps.append(read("/api/gmail/threads?label=INBOX")) }
        if isReady {
            steps.append { _ = try await self.school.grades() }
            if let student = linked.school.selectedStudentId { steps.append { _ = try await self.school.goals(student) } }
            for monday in weeks { steps.append { _ = try await self.school.courses(monday, monday + 6) } }
            steps.append { _ = try await self.school.schoolLife() }
            steps.append { _ = try await self.school.documents() }
            steps.append { _ = try await self.school.messages("received") }
            steps.append { _ = try await self.school.messages("sent") }
        }
        steps += weeks.map { read("/api/dashboard/week/travel?start=\($0)") }
        steps.append(read("/api/dashboard/today/slots"))
        // Aucun créneau dans le passé.
        steps += weeks.filter { $0 >= mondayOf(today) }.map { read("/api/dashboard/week/slots?start=\($0)") }
        if isReady {
            let upcoming = planner.state.homework.keys.filter { $0 >= today }
            for day in warmupHomeworkDays(today, upcoming) { steps.append { try await self.planner.loadDay(day) } }
        }
        for step in steps {
            if connectivity.state.offline { return }
            do {
                try await step()
            } catch let error as ApiError {
                if error.isOffline { return }
            }
            try await Task.sleep(for: .milliseconds(250))
        }
    }
}
