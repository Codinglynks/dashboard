package app.panel.dashboard.data.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/* Schémas de packages/shared/src/tasks.ts, revision.ts et google.ts. */

@Serializable
enum class Priority(val label: String, val rank: Int) {
    @SerialName("urgent")
    URGENT("Urgente", 0),

    @SerialName("high")
    HIGH("Haute", 1),

    @SerialName("normal")
    NORMAL("Normale", 2),

    @SerialName("low")
    LOW("Basse", 3),
}

@Serializable
enum class TaskStatus {
    @SerialName("todo")
    TODO,

    @SerialName("in_progress")
    IN_PROGRESS,

    @SerialName("done")
    DONE,
}

@Serializable
data class Task(
    val id: String,
    val title: String,
    val description: String? = null,
    val estimatedMinutes: Int? = null,
    val priority: Priority = Priority.NORMAL,
    val dueAt: String? = null,
    val status: TaskStatus = TaskStatus.TODO,
    /** `manual`, `ecoledirecte` (dérivée d'un devoir) ou `gmail`. */
    val source: String = "manual",
    val sourceRef: String? = null,
    val scheduledStart: String? = null,
    val scheduledEnd: String? = null,
    val calendarEventId: String? = null,
    val createdAt: String = "",
    val completedAt: String? = null,
    val linkedRef: String? = null,
    val linkedDate: String? = null,
    val linkedSubject: String? = null,
    val planId: String? = null,
    /** Séance dans Google Agenda : `pending` ou `synced` ; absente, elle reste dans Panel. */
    val calendarState: String? = null,
) {
    val isDone get() = status == TaskStatus.DONE
}

@Serializable
class TaskResult(val task: Task)

@Serializable
data class RevisionPlan(
    val id: String,
    val homeworkRef: String,
    val subject: String,
    val examDate: String,
    val dismissedChange: String? = null,
)

/** Séance supprimée dans Panel, mais encore dans Google Agenda. */
@Serializable
data class RevisionRemoval(val id: String, val homeworkRef: String, val start: String)

@Serializable
data class TasksResponse(
    val tasks: List<Task> = emptyList(),
    val revisionPlans: List<RevisionPlan> = emptyList(),
    val revisionRemovals: List<RevisionRemoval> = emptyList(),
)

/** Ce que Google Agenda n'a pas encore reçu, après une suppression. */
@Serializable
data class RevisionCalendar(
    val removals: List<RevisionRemoval> = emptyList(),
    val calendarError: String? = null,
)

@Serializable
data class RevisionResult(
    val plan: RevisionPlan? = null,
    val tasks: List<Task> = emptyList(),
    val created: Boolean = false,
    val removals: List<RevisionRemoval> = emptyList(),
    val calendarError: String? = null,
)

@Serializable
class RevisionPlanResult(val plan: RevisionPlan)

@Serializable
data class RevisionSync(val changed: Boolean = false, val calendarError: String? = null)

@Serializable
class RevisionObjectives(val objectives: List<String?> = emptyList())

@Serializable
data class Slot(val start: String, val end: String)

@Serializable
data class BusyTime(val start: String, val end: String, val kind: String, val label: String)

@Serializable
data class RevisionAvailability(
    val timezone: String,
    val slots: List<Slot> = emptyList(),
    val busy: List<BusyTime> = emptyList(),
    val coursesIssue: CoursesIssue? = null,
    val aiLinked: Boolean = false,
    /** L'IA sans clé est choisie : c'est l'application qui lui demande les objectifs. */
    val aiKeyless: Boolean = false,
)

/** Pourquoi les cours manquent (ou datent) dans des créneaux libres. */
@Serializable
data class CoursesIssue(val reason: String, val school: String = "ecoledirecte", val fetchedAt: String? = null)

@Serializable
data class FreeSlots(val slots: List<Slot> = emptyList(), val coursesIssue: CoursesIssue? = null)

/** Une partie de page peut échouer sans faire échouer les autres. */
@Serializable
data class Section<T>(val ok: Boolean = false, val data: T? = null, val error: String? = null)

@Serializable
data class Travel(val start: String, val end: String, val from: String? = null, val to: String? = null)

@Serializable
data class CalendarEvent(
    val id: String,
    val title: String,
    val start: String,
    val end: String,
    val allDay: Boolean = false,
    val location: String? = null,
    val htmlLink: String? = null,
    val taskId: String? = null,
    val planId: String? = null,
)

@Serializable
class CalendarEvents(val events: List<CalendarEvent> = emptyList())

@Serializable
class RemovedEvents(val removed: List<String> = emptyList())

@Serializable
data class Suggestion(val taskId: String, val title: String, val start: String, val end: String)

@Serializable
data class Unplanned(val taskId: String, val reason: String)

@Serializable
data class Suggestions(
    val suggestions: List<Suggestion> = emptyList(),
    val unplanned: List<Unplanned> = emptyList(),
    val coursesIssue: CoursesIssue? = null,
)

@Serializable
data class WeekView(
    val from: String,
    val to: String,
    val timezone: String = "Europe/Paris",
    val events: Section<List<CalendarEvent>> = Section(),
    val scheduledTasks: List<Task> = emptyList(),
)

@Serializable
data class TodayMails(
    val messages: List<MailSummary> = emptyList(),
    val unreadTotal: Int? = null,
    val toReply: List<MailSummary> = emptyList(),
    val toReplyTotal: Int = 0,
)

@Serializable
data class TodayView(
    val date: String,
    val timezone: String = "Europe/Paris",
    val events: Section<List<CalendarEvent>> = Section(),
    val tasks: List<Task> = emptyList(),
    val mails: Section<TodayMails> = Section(),
)

@Serializable
data class TimeRange(val start: String, val end: String)

/** Règles de temps libre (Paramètres › Temps libre). */
@Serializable
data class TimeSettings(
    val timezone: String = "Europe/Paris",
    val dayStart: String = "08:00",
    val dayEnd: String = "22:00",
    val breaks: List<TimeRange> = emptyList(),
    val lunchEnabled: Boolean = true,
    val lunchStart: String = "12:00",
    val lunchEnd: String = "13:30",
    /** 0 = dimanche. */
    val excludedDays: List<Int> = emptyList(),
    val minSlotMinutes: Int = 30,
    val travelMinutes: Int = 30,
)

@Serializable
data class GoogleFeatures(
    val calendar: Boolean = false,
    val gmail: Boolean = false,
    @SerialName("gmail_send") val send: Boolean = false,
    @SerialName("gmail_modify") val modify: Boolean = false,
)

@Serializable
data class GoogleStatus(
    val enabled: Boolean = false,
    val gmailEnabled: Boolean = false,
    val linked: Boolean = false,
    val email: String? = null,
    val features: GoogleFeatures = GoogleFeatures(),
    val needsReauth: Boolean = false,
) {
    val hasCalendar get() = enabled && features.calendar
    val hasGmail get() = enabled && gmailEnabled && features.gmail
    val canPlan get() = hasCalendar && !needsReauth
}
