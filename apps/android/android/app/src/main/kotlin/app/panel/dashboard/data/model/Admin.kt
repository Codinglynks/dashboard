package app.panel.dashboard.data.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement

/* Schémas de packages/shared/src/admin.ts, announcements.ts et android.ts. */

@Serializable
class AdminUnlock(val adminUnlockSeconds: Long = 0)

@Serializable
data class AdminUser(
    val id: String,
    val displayName: String,
    val role: Role = Role.USER,
    val active: Boolean = true,
    val createdAt: String,
    val identities: List<Identity> = emptyList(),
    val onboardingStatus: String = "idle",
    val lastSeenAt: String? = null,
    val privacyAcceptedAt: String? = null,
    val privacyVersion: String? = null,
)

@Serializable
data class AdminUsers(val users: List<AdminUser> = emptyList())

@Serializable
data class AdminInvitation(
    val id: String,
    val kind: String = "invite",
    val role: Role = Role.USER,
    val note: String? = null,
    val targetUserName: String? = null,
    val expiresAt: String,
)

@Serializable
data class AdminInvitations(val invitations: List<AdminInvitation> = emptyList())

/** Lien à usage unique : l'API ne le donne qu'une fois. */
@Serializable
class AdminLink(val url: String, val expiresAt: String)

@Serializable
enum class AnnouncementLevel(val id: String, val label: String) {
    @SerialName("info")
    INFO("info", "Information"),

    @SerialName("important")
    IMPORTANT("important", "Important"),

    @SerialName("urgent")
    URGENT("urgent", "Urgent"),
}

@Serializable
data class AdminAnnouncement(
    val id: String,
    val title: String,
    val message: String,
    val level: AnnouncementLevel = AnnouncementLevel.INFO,
    val createdAt: String,
    val expiresAt: String? = null,
    val active: Boolean = true,
    /** `active`, `expired` ou `inactive`. */
    val status: String = "active",
    val createdByName: String? = null,
    val readCount: Int = 0,
) {
    val isShown get() = status == "active"
}

@Serializable
data class AdminAnnouncements(val announcements: List<AdminAnnouncement> = emptyList(), val userCount: Int = 0)

@Serializable
data class LogEntry(
    val id: Long,
    val createdAt: String,
    val level: String,
    val category: String,
    val event: String,
    val userName: String? = null,
    val method: String? = null,
    val ip: String? = null,
    val detail: JsonElement? = null,
)

/** `nextBefore` : suite, plus ancienne, s'il y en a une. */
@Serializable
data class LogPage(val logs: List<LogEntry> = emptyList(), val nextBefore: Long? = null)

@Serializable
data class AuditEntry(
    val id: Long,
    val createdAt: String,
    val actorName: String? = null,
    val action: String,
    val targetUserName: String? = null,
    val ip: String? = null,
)

@Serializable
data class AuditLog(val entries: List<AuditEntry> = emptyList())

@Serializable
data class SyncStatus(
    val userId: String,
    val userName: String,
    val kind: String,
    val lastSyncAt: String? = null,
    val lastStatus: String? = null,
    val lastError: String? = null,
)

@Serializable
data class SyncStatuses(val sync: List<SyncStatus> = emptyList())

/** Version Android nécessaire, et dernière version publiée. */
@Serializable
data class AndroidMinimum(val version: String? = null, val published: String? = null)
