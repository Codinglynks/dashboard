import Foundation
import Observation

enum SessionState: Equatable, Sendable {
    case loading
    /// Panel injoignable au premier lancement : ni session ni copie enregistrée.
    case unreachable(String)
    case signedOut
    case signedIn(SessionUser)
}

@MainActor
@Observable
final class SessionRepository {
    private static let path = "/api/auth/session"

    private(set) var state = SessionState.loading

    @ObservationIgnored private let api: PanelApi
    @ObservationIgnored private let cache: ResponseCache
    @ObservationIgnored private let cookies: PanelCookies
    @ObservationIgnored private let outbox: Outbox
    @ObservationIgnored private let preferences: Preferences
    @ObservationIgnored private let push: PushDevice
    @ObservationIgnored private let files: FileStore

    init(
        api: PanelApi,
        cache: ResponseCache,
        cookies: PanelCookies,
        outbox: Outbox,
        preferences: Preferences,
        push: PushDevice,
        files: FileStore
    ) {
        self.api = api
        self.cache = cache
        self.cookies = cookies
        self.outbox = outbox
        self.preferences = preferences
        self.push = push
        self.files = files
        api.onRefusal = { [weak self] in self?.refused($0) }
    }

    var user: SessionUser? {
        if case .signedIn(let user) = state { user } else { nil }
    }

    private func refused(_ refusal: AccessRefusal) {
        switch refusal {
        case .privacy: updateUser { $0.privacyAccepted = false }
        case .totpSetup: updateUser { $0.totpSetupRequired = true }
        // Déconnecté ailleurs, ou session expirée : les données de l'appareil sont effacées.
        case .signedOut:
            guard user != nil else { return }
            forget()
            state = .signedOut
        }
    }

    func refresh() async throws {
        let session: Read<SessionInfo>
        do {
            session = try await api.read(Self.path)
        } catch let error as ApiError {
            if user == nil { state = .unreachable(error.message) }
            return
        }
        // Jeton d'une copie enregistrée : peut-être périmé, il sera redemandé.
        api.setCsrf(session.saved ? nil : session.value.csrfToken)
        let user = session.value.authenticated ? session.value.user : nil
        if let previous = preferences.lastUser, previous != user?.id { forget() }
        if let user { preferences.lastUser = user.id }
        outbox.setUser(user?.id)
        let next = user.map(SessionState.signedIn) ?? .signedOut
        if next != state { state = next }
    }

    func updateUser(_ change: (inout SessionUser) -> Void) {
        guard var user else { return }
        change(&user)
        state = .signedIn(user)
    }

    func config() async throws -> AuthConfig { try await api.get("/api/auth/config") }

    /// Hors ligne, les données de l'appareil sont tout de même effacées.
    func logout() async throws {
        do {
            try await api.post("/api/auth/logout")
        } catch let error as ApiError where error.isOffline {
            // Voir ci-dessus.
        }
        forget()
        state = .signedOut
    }

    private func forget() {
        api.setCsrf(nil)
        cache.clear()
        cookies.clear()
        outbox.setUser(nil)
        preferences.lastUser = nil
        push.release()
        files.clear()
    }
}
