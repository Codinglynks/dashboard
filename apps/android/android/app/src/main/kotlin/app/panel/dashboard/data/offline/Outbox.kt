package app.panel.dashboard.data.offline

import android.content.Context
import androidx.core.content.edit
import app.panel.dashboard.data.api.PanelJson
import app.panel.dashboard.data.model.HomeworkSummary
import app.panel.dashboard.data.model.School
import app.panel.dashboard.data.model.Task
import app.panel.dashboard.data.model.TaskStatus
import app.panel.dashboard.domain.HomeworkItem
import app.panel.dashboard.domain.PanelClock
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException

/**
 * Devoirs et tâches cochés hors ligne, gardés par compte puis envoyés au retour de la connexion (`edp/outbox.ts` du
 * site). Seule la dernière valeur de chacun est gardée.
 */
@Serializable
data class Pending(
    /** Par école : leurs identifiants peuvent se recouvrir. */
    val homework: Map<String, Map<Long, Boolean>> = emptyMap(),
    val tasks: Map<String, TaskStatus> = emptyMap(),
) {
    val count get() = homework.values.sumOf { it.size } + tasks.size

    fun homeworkOf(school: School) = homework[school.id].orEmpty()

    fun withHomework(school: School, id: Long, done: Boolean) =
        copy(homework = homework + (school.id to homeworkOf(school) + (id to done)))

    fun withTask(id: String, status: TaskStatus) = copy(tasks = tasks + (id to status))

    /** Retire ce qui a été envoyé, sauf ce qui a changé pendant l'envoi. */
    fun withoutHomework(school: School, sent: Map<Long, Boolean>) =
        copy(homework = homework + (school.id to homeworkOf(school).filterNot { (id, done) -> sent[id] == done }))

    fun withoutTask(id: String, status: TaskStatus) = if (tasks[id] == status) copy(tasks = tasks - id) else this

    fun apply(school: School, item: HomeworkItem): HomeworkItem =
        homeworkOf(school)[item.id]?.let { item.copy(isDone = it) } ?: item

    fun apply(school: School, item: HomeworkSummary): HomeworkSummary =
        homeworkOf(school)[item.idDevoir]?.let { item.copy(effectue = it) } ?: item

    fun apply(task: Task): Task {
        val status = tasks[task.id] ?: return task
        return if (status == task.status) task else task.withStatus(status)
    }
}

fun Task.withStatus(status: TaskStatus) = copy(
    status = status,
    completedAt = if (status == TaskStatus.DONE) completedAt ?: PanelClock.now().toString() else null,
)

class Outbox(context: Context) {
    private val preferences = context.getSharedPreferences("outbox", Context.MODE_PRIVATE)
    private var user: String? = null
    private val current = MutableStateFlow(Pending())
    val state = current.asStateFlow()

    fun setUser(id: String?) {
        user = id
        current.value = id?.let(::load) ?: Pending()
    }

    private fun load(id: String): Pending = try {
        preferences.getString(id, null)?.let { PanelJson.decodeFromString(Pending.serializer(), it) }
    } catch (_: SerializationException) {
        null
    } ?: Pending()

    @Synchronized
    fun update(change: (Pending) -> Pending) {
        val id = user ?: return
        val next = change(current.value)
        current.value = next
        preferences.edit {
            if (next.count == 0) remove(id) else putString(id, PanelJson.encodeToString(Pending.serializer(), next))
        }
    }
}
