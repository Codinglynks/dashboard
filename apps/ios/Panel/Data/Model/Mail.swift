import Foundation

/* Schémas de packages/shared/src/gmail.ts. */

struct MailReply: Decodable, Equatable, Hashable, Sendable {
    enum IsRules: Fallback { static let value = "rules" }

    @Or<IsRules> var source: String = "rules"
    var minutes: Int?
    var dueDate: String?
}

struct MailSummary: Decodable, Equatable, Hashable, Identifiable, Sendable {
    let id: String
    var threadId: String?
    var fromName: String?
    var fromAddr: String?
    var subject: String?
    var date: String?
    @OrDefault var unread: Bool = false
    var reply: MailReply?
}

struct MailLabel: Decodable, Equatable, Hashable, Identifiable, Sendable {
    enum IsUser: Fallback { static let value = "user" }

    let id: String
    let name: String
    @Or<IsUser> var kind: String = "user"
}

struct MailThread: Decodable, Equatable, Hashable, Identifiable, Sendable {
    enum IsOne: Fallback { static let value = 1 }

    let id: String
    let lastMessageId: String
    var author: String?
    var subject: String?
    var date: String?
    @OrDefault var unread: Bool = false
    @Or<IsOne> var messageCount: Int = 1
    @OrDefault var hasAttachments: Bool = false
    var reply: MailReply?
    @OrDefault var replyDismissed: Bool = false
}

struct MailThreads: Decodable, Equatable, Sendable {
    let label: String
    @OrDefault var threads: [MailThread] = []
    var lastSyncAt: String?
    var lastStatus: String?
    var lastError: String?
    @OrDefault var analysisPending: Bool = false
}

struct Mailbox: Decodable, Equatable, Sendable {
    @OrDefault var labels: [MailLabel] = []
    var list: MailThreads
}

struct MailAttachment: Decodable, Equatable, Hashable, Sendable {
    let partId: String
    let name: String
    @OrDefault var size: Int = 0
}

struct MailMessage: Decodable, Equatable, Hashable, Identifiable, Sendable {
    let id: String
    var fromName: String?
    var fromAddr: String?
    var replyTo: String?
    var to: String?
    var date: String?
    @OrDefault var unread: Bool = false
    @OrDefault var sent: Bool = false
    @OrDefault var html: String = ""
    @OrDefault var attachments: [MailAttachment] = []
}

struct MailThreadDetail: Decodable, Equatable, Identifiable, Sendable {
    let id: String
    var subject: String?
    @OrDefault var labelIds: [String] = []
    @OrDefault var messages: [MailMessage] = []
}
