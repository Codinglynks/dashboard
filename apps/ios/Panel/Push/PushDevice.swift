import Observation
import UIKit
import UserNotifications

/// Abonnement de cet appareil aux alertes de Panel (Apple), enregistré par l'API pour la session.
@MainActor
@Observable
final class PushDevice {
    enum Permission: Sendable { case unknown, granted, denied }

    /// Alertes choisies pour le compte ; nil : pas encore lues.
    private(set) var status: PushStatus?
    private(set) var permission = Permission.unknown
    private(set) var isSubscribed = false

    /// Les alertes arrivent sur cet appareil.
    var isEnabled: Bool { isSubscribed && permission == .granted }

    @ObservationIgnored private let api: PanelApi
    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private let store: PushStore

    private static let subscription = "/api/push/subscription"

    init(api: PanelApi, defaults: UserDefaults, store: PushStore) {
        self.api = api
        self.defaults = defaults
        self.store = store
        isSubscribed = store.keys != nil
    }

    /// Compte pour lequel l'appareil est abonné : réabonné après une reconnexion, jamais pour un autre compte.
    private var owner: String? {
        get { defaults.string(forKey: "push-owner") }
        set { defaults.set(newValue, forKey: "push-owner") }
    }

    func refresh() async throws {
        await readPermission()
        status = try await api.get("/api/push", as: PushStatus.self)
    }

    /// Demande l'autorisation, puis abonne l'appareil. Refusée : `permission` le dit, sans erreur.
    func enable(_ user: String) async throws {
        _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])
        await readPermission()
        guard permission == .granted else { return }
        do {
            try await subscribe(user)
        } catch {
            // Rien ne reste abonné à moitié : ni clé sur l'appareil, ni case cochée.
            release()
            if error is ApiError || error is CancellationError { throw error }
            throw ApiError(
                status: 0,
                code: "push_subscribe",
                message: "L’application n’a pas pu s’abonner aux notifications. Vérifiez votre connexion, puis réessayez."
            )
        }
    }

    func disable() async throws {
        try await api.delete(Self.subscription)
        owner = nil
        release()
    }

    func update(_ key: String, _ on: Bool) async throws {
        status = try await api.patch("/api/push/settings", [key: .bool(on)], as: PushStatus.self)
    }

    /// Notification d'essai, sur cet appareil seulement.
    func test() async throws {
        try await api.post("/api/push/test")
    }

    /// À l'ouverture : rattache l'abonnement à la session en cours, ou le coupe s'il vient d'un autre compte.
    func sync(_ user: String) async {
        await readPermission()
        guard permission == .granted else { return }
        // Hors ligne ou Apple injoignable : nouvel essai à la prochaine ouverture.
        guard let status = try? await api.get("/api/push", as: PushStatus.self), status.apns else { return }
        if let owner, owner != user {
            release()
        } else if owner != nil || isSubscribed {
            try? await subscribe(user)
        }
    }

    private func subscribe(_ user: String) async throws {
        let token = try await PushRegistration.shared.token()
        let keys = store.keys ?? PushCrypto.generate()
        guard store.save(keys) else { throw PushCrypto.Unreadable() }
        try await api.put(Self.subscription, [
            "deviceToken": .string(token),
            "sandbox": .bool(Self.isSandbox),
            "keys": ["p256dh": .string(keys.p256dh), "auth": .string(keys.auth)],
        ])
        owner = user
        isSubscribed = true
    }

    /// Les clés partent d'abord : même hors ligne, plus rien n'est lisible sur cet appareil.
    func release() {
        store.clear()
        isSubscribed = false
        UIApplication.shared.unregisterForRemoteNotifications()
    }

    private func readPermission() async {
        permission = switch await UNUserNotificationCenter.current().notificationSettings().authorizationStatus {
        case .notDetermined: .unknown
        case .denied: .denied
        default: .granted
        }
    }

    /// Une construction d'essai reçoit ses notifications par les serveurs de test d'Apple.
    private static var isSandbox: Bool {
        #if DEBUG
        true
        #else
        false
        #endif
    }
}
