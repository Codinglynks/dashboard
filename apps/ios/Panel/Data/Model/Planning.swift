import Foundation

/* Schémas de packages/shared/src/tasks.ts, revision.ts et google.ts. */

enum Priority: String, LenientEnum, CaseIterable, Sendable {
    case urgent, high, normal, low

    static var fallback: Priority { .normal }

    var label: String {
        switch self {
        case .urgent: "Urgente"
        case .high: "Haute"
        case .normal: "Normale"
        case .low: "Basse"
        }
    }

    var rank: Int {
        switch self {
        case .urgent: 0
        case .high: 1
        case .normal: 2
        case .low: 3
        }
    }
}

enum TaskStatus: String, LenientEnum, Codable, Sendable {
    case todo
    case inProgress = "in_progress"
    case done

    static var fallback: TaskStatus { .todo }
}

/// `Task` d'Android : ce nom est déjà pris en Swift.
struct PlannerTask: Decodable, Equatable, Hashable, Identifiable, Sendable {
    enum IsManual: Fallback { static let value = "manual" }

    let id: String
    var title: String
    var description: String?
    var estimatedMinutes: Int?
    @OrDefault var priority: Priority = .normal
    var dueAt: String?
    @OrDefault var status: TaskStatus = .todo
    /// `manual`, `ecoledirecte` (dérivée d'un devoir) ou `gmail`.
    @Or<IsManual> var source: String = "manual"
    var sourceRef: String?
    var scheduledStart: String?
    var scheduledEnd: String?
    var calendarEventId: String?
    @OrDefault var createdAt: String = ""
    var completedAt: String?
    var linkedRef: String?
    var linkedDate: String?
    var linkedSubject: String?
    var planId: String?
    /// Séance dans Google Agenda : `pending` ou `synced` ; absente, elle reste dans Panel.
    var calendarState: String?

    var isDone: Bool { status == .done }
}

struct TaskResult: Decodable, Sendable {
    let task: PlannerTask
}

struct RevisionPlan: Decodable, Equatable, Hashable, Identifiable, Sendable {
    let id: String
    let homeworkRef: String
    var subject: String
    var examDate: String
    var dismissedChange: String?
}

/// Séance supprimée dans Panel, mais encore dans Google Agenda.
struct RevisionRemoval: Decodable, Equatable, Hashable, Identifiable, Sendable {
    let id: String
    let homeworkRef: String
    let start: String
}

struct TasksResponse: Decodable, Sendable {
    @OrDefault var tasks: [PlannerTask] = []
    @OrDefault var revisionPlans: [RevisionPlan] = []
    @OrDefault var revisionRemovals: [RevisionRemoval] = []
}

/// Ce que Google Agenda n'a pas encore reçu, après une suppression.
struct RevisionCalendar: Decodable, Sendable {
    @OrDefault var removals: [RevisionRemoval] = []
    var calendarError: String?
}

struct RevisionResult: Decodable, Sendable {
    var plan: RevisionPlan?
    @OrDefault var tasks: [PlannerTask] = []
    @OrDefault var created: Bool = false
    @OrDefault var removals: [RevisionRemoval] = []
    var calendarError: String?
}

struct RevisionPlanResult: Decodable, Sendable {
    let plan: RevisionPlan
}

struct RevisionSync: Decodable, Sendable {
    @OrDefault var changed: Bool = false
    var calendarError: String?
}

struct RevisionObjectives: Decodable, Sendable {
    @OrDefault var objectives: [String?] = []
}

struct Slot: Decodable, Equatable, Hashable, Sendable {
    let start: String
    let end: String
}

struct BusyTime: Decodable, Equatable, Hashable, Sendable {
    let start: String
    let end: String
    let kind: String
    let label: String
}

struct RevisionAvailability: Decodable, Equatable, Sendable {
    let timezone: String
    @OrDefault var slots: [Slot] = []
    @OrDefault var busy: [BusyTime] = []
    var coursesIssue: CoursesIssue?
    @OrDefault var aiLinked: Bool = false
}

/// Pourquoi les cours manquent (ou datent) dans des créneaux libres.
struct CoursesIssue: Decodable, Equatable, Hashable, Sendable {
    enum IsEcoleDirecte: Fallback { static let value = "ecoledirecte" }

    let reason: String
    @Or<IsEcoleDirecte> var school: String = "ecoledirecte"
    var fetchedAt: String?
}

struct FreeSlots: Decodable, Equatable, Sendable {
    @OrDefault var slots: [Slot] = []
    var coursesIssue: CoursesIssue?
}

/// `Section` d'Android : une partie de page peut échouer sans faire échouer les autres.
struct Part<Value: Decodable>: Decodable {
    @OrDefault var ok: Bool = false
    var data: Value?
    var error: String?
}

extension Part: Equatable where Value: Equatable {}
extension Part: Sendable where Value: Sendable {}

extension Part: HasDefault {
    static var fallback: Part { Part() }
}

struct Travel: Decodable, Equatable, Hashable, Sendable {
    let start: String
    let end: String
    var from: String?
    var to: String?
}

struct CalendarEvent: Decodable, Equatable, Hashable, Identifiable, Sendable {
    let id: String
    var title: String
    var start: String
    var end: String
    @OrDefault var allDay: Bool = false
    var location: String?
    var htmlLink: String?
    var taskId: String?
    var planId: String?
}

struct CalendarEvents: Decodable, Sendable {
    @OrDefault var events: [CalendarEvent] = []
}

struct RemovedEvents: Decodable, Sendable {
    @OrDefault var removed: [String] = []
}

struct Suggestion: Decodable, Equatable, Hashable, Sendable {
    let taskId: String
    let title: String
    let start: String
    let end: String
}

struct Unplanned: Decodable, Equatable, Hashable, Sendable {
    let taskId: String
    let reason: String
}

struct Suggestions: Decodable, Equatable, Sendable {
    @OrDefault var suggestions: [Suggestion] = []
    @OrDefault var unplanned: [Unplanned] = []
    var coursesIssue: CoursesIssue?
}

enum IsParis: Fallback {
    static let value = "Europe/Paris"
}

struct WeekView: Decodable, Equatable, Sendable {
    let from: String
    let to: String
    @Or<IsParis> var timezone: String = "Europe/Paris"
    @OrDefault var events: Part<[CalendarEvent]> = Part()
    @OrDefault var scheduledTasks: [PlannerTask] = []
}

struct TodayMails: Decodable, Equatable, Sendable {
    @OrDefault var messages: [MailSummary] = []
    var unreadTotal: Int?
    @OrDefault var toReply: [MailSummary] = []
    @OrDefault var toReplyTotal: Int = 0
}

struct TodayView: Decodable, Equatable, Sendable {
    let date: String
    @Or<IsParis> var timezone: String = "Europe/Paris"
    @OrDefault var events: Part<[CalendarEvent]> = Part()
    @OrDefault var tasks: [PlannerTask] = []
    @OrDefault var mails: Part<TodayMails> = Part()
}

struct TimeRange: Decodable, Equatable, Hashable, Sendable {
    var start: String
    var end: String
}

/// Règles de temps libre (Paramètres › Temps libre).
struct TimeSettings: Decodable, Equatable, Sendable {
    enum DayStart: Fallback { static let value = "08:00" }
    enum DayEnd: Fallback { static let value = "22:00" }
    enum LunchStart: Fallback { static let value = "12:00" }
    enum LunchEnd: Fallback { static let value = "13:30" }
    enum HalfHour: Fallback { static let value = 30 }

    @Or<IsParis> var timezone: String = "Europe/Paris"
    @Or<DayStart> var dayStart: String = "08:00"
    @Or<DayEnd> var dayEnd: String = "22:00"
    @OrDefault var breaks: [TimeRange] = []
    @Or<IsTrue> var lunchEnabled: Bool = true
    @Or<LunchStart> var lunchStart: String = "12:00"
    @Or<LunchEnd> var lunchEnd: String = "13:30"
    /// 0 = dimanche.
    @OrDefault var excludedDays: [Int] = []
    @Or<HalfHour> var minSlotMinutes: Int = 30
    @Or<HalfHour> var travelMinutes: Int = 30
}

struct GoogleFeatures: Decodable, Equatable, Sendable {
    @OrDefault var calendar: Bool = false
    @OrDefault var gmail: Bool = false
    @OrDefault var send: Bool = false
    @OrDefault var modify: Bool = false

    private enum CodingKeys: String, CodingKey {
        case calendar, gmail
        case send = "gmail_send"
        case modify = "gmail_modify"
    }
}

extension GoogleFeatures: HasDefault {
    static var fallback: GoogleFeatures { GoogleFeatures() }
}

struct GoogleStatus: Decodable, Equatable, Sendable {
    @OrDefault var enabled: Bool = false
    @OrDefault var gmailEnabled: Bool = false
    @OrDefault var linked: Bool = false
    var email: String?
    @OrDefault var features: GoogleFeatures = GoogleFeatures()
    @OrDefault var needsReauth: Bool = false

    var hasCalendar: Bool { enabled && features.calendar }
    var hasGmail: Bool { enabled && gmailEnabled && features.gmail }
    var canPlan: Bool { hasCalendar && !needsReauth }
}
