package app.panel.dashboard.data.repo

import app.panel.dashboard.data.api.ApiException
import app.panel.dashboard.data.api.PanelApi
import app.panel.dashboard.data.api.isOffline
import app.panel.dashboard.data.model.Ok
import app.panel.dashboard.data.model.Priority
import app.panel.dashboard.data.model.RevisionAvailability
import app.panel.dashboard.data.model.RevisionCalendar
import app.panel.dashboard.data.model.RevisionObjectives
import app.panel.dashboard.data.model.RevisionPlan
import app.panel.dashboard.data.model.RevisionPlanResult
import app.panel.dashboard.data.model.RevisionRemoval
import app.panel.dashboard.data.model.RevisionResult
import app.panel.dashboard.data.model.RevisionSync
import app.panel.dashboard.data.model.School
import app.panel.dashboard.data.model.Task
import app.panel.dashboard.data.model.TaskResult
import app.panel.dashboard.data.model.TaskStatus
import app.panel.dashboard.data.model.TasksResponse
import app.panel.dashboard.data.model.TimeSettings
import app.panel.dashboard.data.offline.Connectivity
import app.panel.dashboard.data.offline.Outbox
import app.panel.dashboard.data.offline.withStatus
import app.panel.dashboard.domain.DEFAULT_ZONE
import app.panel.dashboard.domain.Exam
import app.panel.dashboard.domain.ExamChange
import app.panel.dashboard.domain.FollowedExams
import app.panel.dashboard.domain.HomeworkItem
import app.panel.dashboard.domain.Notebook
import app.panel.dashboard.domain.PanelClock
import app.panel.dashboard.domain.SessionRow
import app.panel.dashboard.domain.UpcomingHomework
import app.panel.dashboard.domain.dateOf
import app.panel.dashboard.domain.daysBetween
import app.panel.dashboard.domain.followExams
import app.panel.dashboard.domain.homeworkOf
import app.panel.dashboard.domain.homeworkRef
import app.panel.dashboard.domain.mergeNotebook
import app.panel.dashboard.domain.zoneOf
import java.time.LocalDate
import java.time.ZoneId
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray

/** Champs de l'éditeur de tâche. */
data class TaskDraft(
    val title: String,
    val description: String? = null,
    val estimatedMinutes: Int? = null,
    val priority: Priority = Priority.NORMAL,
    val dueAt: String? = null,
    val linkedTo: Exam? = null,
)

data class PlannerState(
    /** Null avant le premier chargement. */
    val tasks: List<Task>? = null,
    val plans: List<RevisionPlan> = emptyList(),
    /** Séances supprimées dans Panel, mais encore dans Google Agenda. */
    val removals: List<RevisionRemoval> = emptyList(),
    val homework: Map<LocalDate, List<HomeworkItem>> = emptyMap(),
    val homeworkLoaded: Boolean = false,
    val zone: ZoneId = DEFAULT_ZONE,
    val upcoming: UpcomingHomework? = null,
) {
    val today: LocalDate get() = PanelClock.today(zone)
    val followed: FollowedExams by lazy { followExams(plans, upcoming, today) }
    val notebook: Notebook by lazy { mergeNotebook(homework, tasks.orEmpty(), zone, today, followed.changes) }

    fun homeworkByRef(ref: String?) = ref?.let { homework.values.asSequence().flatten().find { h -> h.ref == it } }
}

/** Tâches, devoirs et plans de révision, partagés par l'accueil, le cahier de textes et l'agenda. */
class PlannerRepository(
    private val api: PanelApi,
    private val school: SchoolRepository,
    private val integrations: IntegrationsRepository,
    private val outbox: Outbox,
    connectivity: Connectivity,
    scope: CoroutineScope,
) {
    private val current = MutableStateFlow(PlannerState())
    val state = combine(current, outbox.state, integrations.state) { state, pending, linked ->
        if (pending.count == 0) return@combine state
        val source = linked?.source ?: School.ECOLE_DIRECTE
        state.copy(
            tasks = state.tasks?.map(pending::apply),
            homework = state.homework.mapValues { (_, items) -> items.map { pending.apply(source, it) } },
        )
    }.stateIn(scope, SharingStarted.Eagerly, PlannerState())

    private val flushing = Mutex()

    init {
        scope.launch {
            connectivity.state.map { it.offline }.distinctUntilChanged().collect { offline -> if (!offline) flush() }
        }
    }

    fun reset() {
        current.value = PlannerState()
    }

    /** Autre élève ou autre école : ses devoirs remplacent les précédents. */
    fun forgetHomework() = current.update {
        it.copy(homework = emptyMap(), homeworkLoaded = false, upcoming = null)
    }

    // --- Lecture ---

    suspend fun loadTasks() {
        val response = api.get<TasksResponse>("/api/tasks")
        current.update {
            it.copy(tasks = response.tasks, plans = response.revisionPlans, removals = response.revisionRemovals)
        }
    }

    suspend fun loadZone() {
        val settings = api.get<TimeSettings>("/api/settings")
        current.update { it.copy(zone = zoneOf(settings.timezone)) }
    }

    fun setZone(zone: ZoneId) = current.update { it.copy(zone = zone) }

    private fun refs(): (Long) -> String? {
        val linked = integrations.value
        val student = linked.school.selectedStudentId ?: return { null }
        return { homeworkRef(student, it, linked.source) }
    }

    suspend fun loadHomework() {
        val linked = integrations.value
        if (!linked.schoolReady) return
        val refs = refs()
        val read = school.homework()
        val days = read.value.days.mapNotNull { (day, items) ->
            val date = dateOf(day) ?: return@mapNotNull null
            date to items.map { homeworkOf(it, date, refs) }
        }.toMap()
        current.update { state ->
            // Un jour déjà lu en détail garde son énoncé ; l'état « effectué » vient de la liste, plus récente.
            val merged = days.mapValues { (date, items) ->
                val known = state.homework[date].orEmpty().filter { it.isDetailed }
                if (known.isEmpty()) return@mapValues items
                val listed = items.associateBy { it.id }
                known.map { item -> listed[item.id]?.let { item.copy(isDone = it.isDone) } ?: item } +
                    items.filter { item -> known.none { it.id == item.id } }
            }
            // Liste complète et à jour : un contrôle absent a bien disparu.
            val sure = !read.saved && read.value.complete
            val until = if (linked.source == School.PRONOTE) state.today.plusDays(PRONOTE_HOMEWORK_DAYS) else null
            state.copy(
                homework = state.homework.filterKeys { it !in days } + merged,
                homeworkLoaded = true,
                upcoming = if (sure) {
                    UpcomingHomework(linked.school.selectedStudentId!!, linked.source, until, days.values.flatten())
                } else {
                    state.upcoming
                },
            )
        }
    }

    /** Énoncés, pièces jointes et contenu des séances d'un jour. */
    suspend fun loadDay(date: LocalDate, force: Boolean = false): List<HomeworkItem> {
        val known = current.value.homework[date]
        if (!integrations.value.schoolReady) return known.orEmpty()
        if (!force && known != null && known.isNotEmpty() && known.all { it.isDetailed }) return known
        val refs = refs()
        val items = school.homeworkDay(date).matieres.mapNotNull { homeworkOf(it, date, refs) }
        current.update { it.copy(homework = it.homework + (date to items)) }
        return items
    }

    // --- Cocher ---

    suspend fun setDone(item: HomeworkItem, done: Boolean) {
        val source = school.source
        val before = current.value.homework
        updateHomework(item) { it.copy(isDone = done) }
        try {
            school.setHomeworkDone(mapOf(item.id to done))
        } catch (error: ApiException) {
            if (error.isOffline) {
                outbox.update { it.withHomework(source, item.id, done) }
            } else {
                current.update { it.copy(homework = before) }
                throw error
            }
        }
    }

    private fun updateHomework(item: HomeworkItem, change: (HomeworkItem) -> HomeworkItem) = current.update { state ->
        val items = state.homework[item.date] ?: return@update state
        state.copy(homework = state.homework + (item.date to items.map { if (it.id == item.id) change(it) else it }))
    }

    suspend fun setDone(task: Task, done: Boolean) {
        val status = if (done) TaskStatus.DONE else TaskStatus.TODO
        apply(task.withStatus(status))
        try {
            apply(patchTask(task.id, buildJsonObject { put("status", statusName(status)) }))
        } catch (error: ApiException) {
            if (error.isOffline) {
                outbox.update { it.withTask(task.id, status) }
            } else {
                apply(task)
                throw error
            }
        }
    }

    private fun statusName(status: TaskStatus) = status.name.lowercase()

    /** Envoie ce qui a été coché hors ligne. Refusé par le serveur : abandonné ; pas parti : gardé. */
    suspend fun flush() {
        if (!flushing.tryLock()) return
        try {
            val pending = outbox.state.value
            if (pending.count == 0) return
            var sent = false
            for (source in School.entries) {
                val homework = pending.homeworkOf(source)
                if (homework.isEmpty() || source != school.source) continue
                try {
                    school.setHomeworkDone(homework, source)
                    sent = true
                } catch (error: ApiException) {
                    if (error.canRetryLater) return
                }
                homework.forEach { (id, done) ->
                    current.update { state ->
                        state.copy(
                            homework = state.homework.mapValues { (_, items) ->
                                items.map { if (it.id == id) it.copy(isDone = done) else it }
                            },
                        )
                    }
                }
                outbox.update { it.withoutHomework(source, homework) }
            }
            for ((id, status) in pending.tasks) {
                try {
                    apply(patchTask(id, buildJsonObject { put("status", statusName(status)) }))
                    sent = true
                } catch (error: ApiException) {
                    if (error.canRetryLater) return
                }
                outbox.update { it.withoutTask(id, status) }
            }
            if (sent) quietly { loadTasks() }
        } finally {
            flushing.unlock()
        }
    }

    // --- Tâches ---

    fun apply(task: Task) = current.update { state ->
        val tasks = state.tasks.orEmpty()
        state.copy(tasks = if (tasks.any { it.id == task.id }) tasks.map { if (it.id == task.id) task else it } else tasks + task)
    }

    private suspend fun patchTask(id: String, patch: JsonElement) = api.patch<TaskResult>("/api/tasks/${encode(id)}", patch).task

    private fun body(draft: TaskDraft, withLink: Boolean) = buildJsonObject {
        put("title", draft.title.trim())
        put("description", draft.description?.trim()?.ifEmpty { null }.orNull())
        put("estimatedMinutes", draft.estimatedMinutes?.let(::JsonPrimitive) ?: JsonNull)
        put("priority", draft.priority.name.lowercase())
        put("dueAt", draft.dueAt.orNull())
        if (withLink && draft.linkedTo != null) {
            put("linkedRef", draft.linkedTo.ref)
            put("linkedDate", draft.linkedTo.date.toString())
            put("linkedSubject", draft.linkedTo.subject)
        }
    }

    private fun String?.orNull(): JsonElement = this?.let(::JsonPrimitive) ?: JsonNull

    suspend fun createTask(draft: TaskDraft): Task =
        api.post<TaskResult>("/api/tasks", body(draft, withLink = true)).task.also(::apply)

    suspend fun updateTask(id: String, draft: TaskDraft): Task = patchTask(id, body(draft, withLink = false)).also(::apply)

    suspend fun deleteTask(task: Task): RevisionCalendar {
        val result = api.delete<RevisionCalendar>("/api/tasks/${encode(task.id)}")
        current.update { state ->
            val tasks = state.tasks.orEmpty().filter { it.id != task.id }
            state.copy(
                tasks = tasks,
                plans = state.plans.filter { plan -> plan.id != task.planId || tasks.any { it.planId == plan.id } },
                removals = if (task.calendarState != null) result.removals else state.removals,
            )
        }
        return result
    }

    /** Tâche qui porte le créneau d'un devoir. */
    suspend fun derivedTask(item: HomeworkItem): Task = school.derivedTask(item.id, item.date, item.subject).also(::apply)

    suspend fun schedule(taskId: String, start: String, end: String): Task = api.post<TaskResult>(
        "/api/calendar/schedule",
        buildJsonObject {
            put("taskId", taskId)
            put("start", start)
            put("end", end)
        },
    ).task.also(::apply)

    /** Retire l'événement Google Agenda ; la tâche reste ouverte. */
    suspend fun unschedule(taskId: String) {
        api.delete<Ok>("/api/calendar/schedule/${encode(taskId)}")
        loadTasks()
    }

    // --- Révisions ---

    suspend fun availability(examDate: LocalDate, planId: String?, google: Boolean): RevisionAvailability = api.get(
        "/api/revision/availability${query("examDate" to examDate, "google" to if (google) 1 else 0, "planId" to planId)}",
    )

    suspend fun objectives(exam: Exam, statement: String, sessions: List<SessionRow>): List<String?> =
        api.post<RevisionObjectives>(
            "/api/revision/objectives",
            buildJsonObject {
                put("subject", exam.subject)
                put("statement", statement)
                putJsonArray("sessions") {
                    sessions.forEach {
                        addJsonObject {
                            put("daysBefore", daysBetween(it.date, exam.date).coerceAtLeast(0))
                            put("minutes", it.minutes)
                        }
                    }
                }
            },
        ).objectives

    suspend fun saveRevision(plan: RevisionPlan?, exam: Exam, rows: List<SessionRow>, google: Boolean): RevisionResult {
        val zone = state.value.zone
        val input = buildJsonObject {
            put("homeworkRef", exam.ref)
            put("subject", exam.subject)
            put("examDate", exam.date.toString())
            put("google", google)
            putJsonArray("sessions") {
                rows.filterNot { it.isDone }.forEach { row ->
                    addJsonObject {
                        if (plan != null && row.task != null) put("id", row.task.id)
                        put("start", row.slot(zone).start)
                        put("minutes", row.minutes)
                        put("objective", row.objective?.trim()?.ifEmpty { null }.orNull())
                    }
                }
            }
        }
        val result = if (plan == null) {
            api.post<RevisionResult>("/api/revision/plans", input)
        } else {
            api.put("/api/revision/plans/${encode(plan.id)}", input)
        }
        applyRevision(result)
        return result
    }

    private fun applyRevision(result: RevisionResult) = current.update { state ->
        val plan = result.plan ?: return@update state.copy(removals = result.removals)
        state.copy(
            plans = state.plans.filter { it.id != plan.id } + plan,
            tasks = state.tasks.orEmpty().filter { it.planId != plan.id } + result.tasks,
            removals = result.removals,
        )
    }

    suspend fun deleteRevision(plan: RevisionPlan): RevisionCalendar {
        val result = api.delete<RevisionCalendar>("/api/revision/plans/${encode(plan.id)}")
        current.update { state ->
            state.copy(
                plans = state.plans.filter { it.id != plan.id },
                tasks = state.tasks?.filter { it.planId != plan.id },
                removals = result.removals,
            )
        }
        return result
    }

    /** Garde le plan tel quel : ce changement du contrôle n'est plus signalé. */
    suspend fun keepRevision(plan: RevisionPlan, change: ExamChange) {
        val saved = api.patch<RevisionPlanResult>(
            "/api/revision/plans/${encode(plan.id)}",
            buildJsonObject { put("dismissedChange", change.key) },
        ).plan
        current.update { state -> state.copy(plans = state.plans.map { if (it.id == saved.id) saved else it }) }
    }

    /** Ajoute le plan à Google Agenda, ou envoie ce qui manque ; renvoie l'erreur éventuelle de Google. */
    suspend fun sendRevision(planId: String): String? {
        val result = api.post<RevisionResult>("/api/revision/plans/${encode(planId)}/sync")
        applyRevision(result)
        return result.calendarError
    }

    suspend fun moveSession(id: String, start: String, minutes: Int): Task = api.patch<TaskResult>(
        "/api/revision/sessions/${encode(id)}",
        buildJsonObject {
            put("start", start)
            put("minutes", minutes)
        },
    ).task.also(::apply)

    /** Reprend les changements faits dans Google Agenda ; il n'est jamais lu si aucune séance n'y figure. */
    suspend fun syncRevisions(force: Boolean = false) {
        val state = current.value
        if (state.removals.isEmpty() && state.tasks.orEmpty().none { it.calendarState != null }) return
        quietly {
            val result = api.post<RevisionSync>("/api/revision/sync", buildJsonObject { put("force", force) })
            if (result.changed) loadTasks()
        }
    }

    private companion object {
        const val PRONOTE_HOMEWORK_DAYS = 28L
    }
}

/** Travail de fond : un échec n'intéresse pas l'utilisateur, il sera refait. */
suspend fun quietly(run: suspend () -> Unit) {
    try {
        run()
    } catch (_: ApiException) {
        // Voir ci-dessus.
    }
}
