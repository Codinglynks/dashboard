package app.panel.dashboard.data.model

import kotlinx.serialization.Serializable

/* Schémas de packages/shared/src/gmail.ts. */

@Serializable
data class MailReply(val source: String = "rules", val minutes: Int? = null, val dueDate: String? = null)

@Serializable
data class MailSummary(
    val id: String,
    val threadId: String? = null,
    val fromName: String? = null,
    val fromAddr: String? = null,
    val subject: String? = null,
    val date: String? = null,
    val unread: Boolean = false,
    val reply: MailReply? = null,
)

@Serializable
data class MailLabel(val id: String, val name: String, val kind: String = "user")

@Serializable
data class MailThread(
    val id: String,
    val lastMessageId: String,
    val author: String? = null,
    val subject: String? = null,
    val date: String? = null,
    val unread: Boolean = false,
    val messageCount: Int = 1,
    val hasAttachments: Boolean = false,
    val reply: MailReply? = null,
    val replyDismissed: Boolean = false,
)

@Serializable
data class MailThreads(
    val label: String,
    val threads: List<MailThread> = emptyList(),
    val lastSyncAt: String? = null,
    val lastStatus: String? = null,
    val lastError: String? = null,
    val analysisPending: Boolean = false,
    /** Des mails attendent l'IA sans clé, appelée par l'application. */
    val keylessPending: Boolean = false,
)

/** Mails suivants à analyser avec l'IA sans clé ; vide : aucun, ou analyse en pause. */
@Serializable
class KeylessMails(val mails: List<KeylessMail> = emptyList())

@Serializable
class KeylessMail(val id: String, val messages: List<AiMessage>)

@Serializable
data class Mailbox(val labels: List<MailLabel> = emptyList(), val list: MailThreads)

@Serializable
data class MailAttachment(val partId: String, val name: String, val size: Long = 0)

@Serializable
data class MailMessage(
    val id: String,
    val fromName: String? = null,
    val fromAddr: String? = null,
    val replyTo: String? = null,
    val to: String? = null,
    val date: String? = null,
    val unread: Boolean = false,
    val sent: Boolean = false,
    val html: String = "",
    val attachments: List<MailAttachment> = emptyList(),
)

@Serializable
data class MailThreadDetail(
    val id: String,
    val subject: String? = null,
    val labelIds: List<String> = emptyList(),
    val messages: List<MailMessage> = emptyList(),
)
