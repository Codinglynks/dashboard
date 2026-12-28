import Foundation
import Observation

/// Comptes reliés à Panel, partagés par tous les écrans.
struct Integrations: Equatable, Sendable {
    var config = AuthConfig()
    var ecoleDirecte = SchoolStatus()
    var pronote = SchoolStatus()
    var google = GoogleStatus()
    /// École affichée : École Directe d'office, Pronote s'il est seul rattaché.
    var source = School.ecoleDirecte

    var school: SchoolStatus { source == .pronote ? pronote : ecoleDirecte }

    /// Élève choisi et session de l'école valide : ses pages peuvent charger.
    var schoolReady: Bool { school.linked && !school.needsReauth && school.selectedStudentId != nil }

    var student: Student? { school.students.first { $0.id == school.selectedStudentId } }
}

@MainActor
@Observable
final class IntegrationsRepository {
    /// Nil tant que les statuts n'ont pas été lus.
    private(set) var state: Integrations?

    @ObservationIgnored private let api: PanelApi
    @ObservationIgnored private let preferences: Preferences

    init(api: PanelApi, preferences: Preferences) {
        self.api = api
        self.preferences = preferences
    }

    var value: Integrations { state ?? Integrations() }

    func reset() {
        state = nil
    }

    func load(_ user: String) async throws {
        async let config = attempt { try await self.api.get("/api/auth/config", as: AuthConfig.self) }
        async let google = attempt { try await self.api.get("/api/google/status", as: GoogleStatus.self) }
        try await reloadSchools(user, config: config, google: google)
    }

    func reloadSchools(_ user: String, config: AuthConfig? = nil, google: GoogleStatus? = nil) async throws {
        async let ed = attempt { try await self.api.get("/api/ecoledirecte/status", as: SchoolStatus.self) }
        // Pronote désactivé sur l'instance : 404, sans objet.
        async let pronote = attempt(missing: SchoolStatus()) {
            try await self.api.get("/api/pronote/status", as: SchoolStatus.self)
        }
        let (edStatus, pronoteStatus) = try await (ed, pronote)
        var next = value
        if let config { next.config = config }
        if let google { next.google = google }
        if let edStatus { next.ecoleDirecte = edStatus }
        if let pronoteStatus { next.pronote = pronoteStatus }
        let derived: School = !next.ecoleDirecte.linked && next.pronote.linked ? .pronote : .ecoleDirecte
        // Statut illisible : ce n'est pas « non rattaché », l'école affichée ne change pas.
        let known = edStatus != nil && pronoteStatus != nil
        if known { preferences.setLastSchool(user, derived) }
        next.source = known ? derived : preferences.lastSchool(user) ?? derived
        if next != state { state = next }
    }

    func reloadGoogle() async throws {
        let status: GoogleStatus = try await api.get("/api/google/status")
        var next = value
        next.google = status
        state = next
    }

    /// L'école vient de refuser son jeton : la reconnexion est proposée sans attendre le statut.
    func markReauth() {
        switch state?.source {
        case .pronote: state?.pronote.needsReauth = true
        case .ecoleDirecte: state?.ecoleDirecte.needsReauth = true
        case nil: break
        }
    }

    func selectStudent(_ user: String, _ id: Int) async throws {
        try await api.put("/api/\(value.source.id)/student", ["studentId": .int(id)])
        try await reloadSchools(user)
    }

    private func attempt<Value: Sendable>(
        missing: Value? = nil,
        _ run: @MainActor () async throws -> Value
    ) async throws -> Value? {
        do {
            return try await run()
        } catch let error as ApiError {
            return error.status == 404 ? missing : nil
        }
    }
}
