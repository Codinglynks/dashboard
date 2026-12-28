import Foundation

/* Schémas de packages/shared/src/auth.ts, onboarding.ts, announcements.ts, releases.ts, push.ts et ai.ts. */

/// Réponse sans contenu utile : seule son arrivée compte.
struct Done: Decodable {
    init() {}
    init(from decoder: any Decoder) throws {}
}

enum Role: String, LenientEnum, Sendable {
    case admin, user

    static var fallback: Role { .user }
}

struct SessionUser: Decodable, Equatable, Sendable {
    enum DashboardPage: Fallback { static let value = "dashboard" }
    enum Eighteen: Fallback { static let value = 18.0 }

    let id: String
    let displayName: String
    @OrDefault var role: Role = .user
    @OrDefault var onboarding: OnboardingState = OnboardingState()
    @Or<DashboardPage> var homePage: String = "dashboard"
    @Or<Eighteen> var goalMaxGrade: Double = 18
    var avatarVersion: String?
    var lastLoginAt: String?
    @Or<IsTrue> var privacyAccepted: Bool = true
    @OrDefault var totpSetupRequired: Bool = false

    var isAdmin: Bool { role == .admin }
}

struct SessionInfo: Decodable, Equatable, Sendable {
    let authenticated: Bool
    let csrfToken: String
    var user: SessionUser?
}

struct AuthConfig: Decodable, Equatable, Sendable {
    @OrDefault var googleEnabled: Bool = false
    @OrDefault var edServerEnabled: Bool = false
    @OrDefault var pronoteEnabled: Bool = false
    var contactEmail: String?
}

struct Identity: Decodable, Equatable, Identifiable, Sendable {
    let id: String
    let provider: String
    var label: String?
    var createdAt: String?
}

struct AccountInfo: Decodable, Equatable, Sendable {
    @OrDefault var identities: [Identity] = []
    @OrDefault var totpEnabled: Bool = false
    @OrDefault var totpLoginRequired: Bool = false
    @OrDefault var hasPassword: Bool = false
    var avatarVersion: String?
}

struct AvatarResult: Decodable, Sendable {
    var avatarVersion: String?
}

/// Réponse des connexions : session ouverte, code TOTP ou QCM École Directe à fournir.
struct LoginResult: Decodable, Equatable, Sendable {
    enum IsOk: Fallback { static let value = "ok" }

    @Or<IsOk> var status: String = "ok"
    var challengeId: String?
    var question: String?
    @OrDefault var propositions: [String] = []
}

struct InvitationInfo: Decodable, Equatable, Sendable {
    let kind: String
    @OrDefault var needsUsername: Bool = false
    @OrDefault var identities: [Identity] = []
    var expiresAt: String?
}

struct TotpSetup: Decodable, Equatable, Sendable {
    let secret: String
    let otpauthUri: String
}

struct HandoffToken: Decodable, Sendable {
    let token: String
}

// MARK: - Assistant de première connexion

enum OnboardingStep: String, Decodable, CaseIterable, Sendable {
    case welcome
    case school = "ed"
    case google, preferences, tour, done
}

struct OnboardingState: Equatable, Sendable {
    var status = "idle"
    var step: OnboardingStep?
    var skipped: [OnboardingStep] = []

    var isPending: Bool { status == "pending" }
}

extension OnboardingState: HasDefault {
    static var fallback: OnboardingState { OnboardingState() }

    private enum CodingKeys: CodingKey {
        case status, step, skipped
    }

    // Une étape inconnue de cette version est ignorée.
    init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        status = try container.decodeIfPresent(String.self, forKey: .status) ?? "idle"
        step = try container.decodeIfPresent(String.self, forKey: .step).flatMap(OnboardingStep.init)
        skipped = try container.decodeIfPresent([String].self, forKey: .skipped)?.compactMap(OnboardingStep.init) ?? []
    }
}

// MARK: - Annonces et versions

struct Announcement: Decodable, Equatable, Identifiable, Sendable {
    enum IsInfo: Fallback { static let value = "info" }

    let id: String
    let title: String
    let message: String
    @Or<IsInfo> var level: String = "info"
    let createdAt: String
    var expiresAt: String?

    var isUrgent: Bool { level == "urgent" }
}

struct Announcements: Decodable, Equatable, Sendable {
    @OrDefault var unread: [Announcement] = []
    @OrDefault var urgent: [Announcement] = []
}

struct Release: Decodable, Equatable, Sendable {
    let tag: String
    let version: String
    @OrDefault var title: String = ""
    @OrDefault var notes: String = ""
    var publishedAt: String?
    @OrDefault var commits: [ReleaseCommit] = []
}

struct ReleaseCommit: Decodable, Equatable, Sendable {
    let sha: String
    let title: String
}

struct ReleaseResponse: Decodable, Sendable {
    var release: Release?
    @OrDefault var unread: Bool = false
}

// MARK: - Notifications

struct PushSettings: Decodable, Equatable, Sendable {
    @OrDefault var grades: Bool = false
    @OrDefault var homework: Bool = false
    @OrDefault var mails: Bool = false
    @OrDefault var reminder: Bool = false
}

extension PushSettings: HasDefault {
    static var fallback: PushSettings { PushSettings() }
}

struct PushStatus: Decodable, Equatable, Sendable {
    @OrDefault var settings: PushSettings = PushSettings()
    /// L'API peut écrire à Apple.
    @OrDefault var apns: Bool = false
}

struct PushSettingsResult: Decodable, Sendable {
    var settings: PushSettings?
}

// MARK: - IA reliée

struct AiSettings: Decodable, Equatable, Sendable {
    let provider: String
    let model: String
    @Or<LoginResult.IsOk> var status: String = "ok"
}

struct AiSettingsResponse: Decodable, Sendable {
    var settings: AiSettings?
}

struct AiModel: Decodable, Equatable, Identifiable, Sendable {
    let id: String
    let name: String
}

struct AiModels: Decodable, Sendable {
    @OrDefault var models: [AiModel] = []
}

/// Nombre de devoirs et de notes relus par `POST /api/ecoledirecte/sync`.
struct SchoolSync: Decodable, Equatable, Sendable {
    @OrDefault var homework: Int = 0
    @OrDefault var grades: Int = 0
}
