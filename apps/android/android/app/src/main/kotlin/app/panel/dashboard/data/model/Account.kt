package app.panel.dashboard.data.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/* Schémas de packages/shared/src/auth.ts, onboarding.ts, announcements.ts, releases.ts, push.ts et ai.ts. */

@Serializable
class Ok(val ok: Boolean = true)

@Serializable
enum class Role {
    @SerialName("admin")
    ADMIN,

    @SerialName("user")
    USER,
}

@Serializable
data class SessionUser(
    val id: String,
    val displayName: String,
    val role: Role = Role.USER,
    val onboarding: OnboardingState = OnboardingState(),
    val homePage: String = "dashboard",
    val goalMaxGrade: Double = 18.0,
    val avatarVersion: String? = null,
    val lastLoginAt: String? = null,
    val privacyAccepted: Boolean = true,
    val totpSetupRequired: Boolean = false,
    /** Temps restant avant que Panel Admin ne se reverrouille ; 0 : un code est demandé. */
    val adminUnlockSeconds: Long = 0,
    /** Ouvert par un appareil de confiance : se referme dès que Panel Admin est quitté. */
    val adminUnlockedByDevice: Boolean = false,
    val hasTrustedDevice: Boolean = false,
) {
    val isAdmin get() = role == Role.ADMIN
    val adminUnlocked get() = adminUnlockSeconds > 0
}

@Serializable
data class SessionInfo(val authenticated: Boolean, val csrfToken: String, val user: SessionUser? = null)

@Serializable
data class AuthConfig(
    val googleEnabled: Boolean = false,
    val edServerEnabled: Boolean = false,
    val pronoteEnabled: Boolean = false,
    val contactEmail: String? = null,
)

@Serializable
data class Identity(val id: String, val provider: String, val label: String? = null, val createdAt: String? = null)

@Serializable
data class AccountInfo(
    val identities: List<Identity> = emptyList(),
    val totpEnabled: Boolean = false,
    val totpLoginRequired: Boolean = false,
    val hasPassword: Boolean = false,
    val avatarVersion: String? = null,
)

@Serializable
data class AvatarResult(val avatarVersion: String? = null)

/** Réponse des connexions : session ouverte, code TOTP ou QCM École Directe à fournir. */
@Serializable
data class LoginResult(
    val status: String = "ok",
    val challengeId: String? = null,
    val question: String? = null,
    val propositions: List<String> = emptyList(),
)

@Serializable
data class InvitationInfo(
    val kind: String,
    val needsUsername: Boolean = false,
    val identities: List<Identity> = emptyList(),
    val expiresAt: String? = null,
)

@Serializable
data class TotpSetup(val secret: String, val otpauthUri: String)

@Serializable
class HandoffToken(val token: String)

// --- Assistant de première connexion ---

@Serializable
enum class OnboardingStep(val id: String) {
    @SerialName("welcome")
    WELCOME("welcome"),

    @SerialName("ed")
    SCHOOL("ed"),

    @SerialName("google")
    GOOGLE("google"),

    @SerialName("preferences")
    PREFERENCES("preferences"),

    @SerialName("tour")
    TOUR("tour"),

    @SerialName("done")
    DONE("done"),
}

@Serializable
data class OnboardingState(
    val status: String = "idle",
    val step: OnboardingStep? = null,
    val skipped: List<OnboardingStep> = emptyList(),
) {
    val isPending get() = status == "pending"
}

// --- Annonces et versions ---

@Serializable
data class Announcement(
    val id: String,
    val title: String,
    val message: String,
    val level: String = "info",
    val createdAt: String,
    val expiresAt: String? = null,
) {
    val isUrgent get() = level == "urgent"
}

@Serializable
data class Announcements(val unread: List<Announcement> = emptyList(), val urgent: List<Announcement> = emptyList())

@Serializable
data class Release(
    val tag: String,
    val version: String,
    val title: String = "",
    val notes: String = "",
    val publishedAt: String? = null,
    val commits: List<ReleaseCommit> = emptyList(),
)

@Serializable
data class ReleaseCommit(val sha: String, val title: String)

@Serializable
data class ReleaseResponse(val release: Release? = null, val unread: Boolean = false)

// --- Alertes ---

@Serializable
data class PushSettings(
    val grades: Boolean = false,
    val homework: Boolean = false,
    val mails: Boolean = false,
    val reminder: Boolean = false,
)

@Serializable
data class PushStatus(val settings: PushSettings = PushSettings(), val fcm: Boolean = false)

@Serializable
data class PushSettingsResult(val settings: PushSettings? = null)

// --- IA reliée ---

@Serializable
data class AiSettings(val provider: String, val model: String, val status: String = "ok")

@Serializable
data class AiSettingsResponse(val settings: AiSettings? = null)

/** Message envoyé à l'IA sans clé. */
@Serializable
data class AiMessage(val role: String, val content: String)

@Serializable
data class AiModel(val id: String, val name: String)

@Serializable
data class AiModels(val models: List<AiModel> = emptyList())

/** Nombre de devoirs et de notes relus par `POST /api/ecoledirecte/sync`. */
@Serializable
data class SchoolSync(val homework: Int = 0, val grades: Int = 0)
