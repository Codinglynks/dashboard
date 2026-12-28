package app.panel.dashboard.data.repo

import app.panel.dashboard.data.api.ApiException
import app.panel.dashboard.data.api.PanelApi
import app.panel.dashboard.data.model.Course
import app.panel.dashboard.data.model.Courses
import app.panel.dashboard.data.model.GradeGoal
import app.panel.dashboard.data.model.GradeGoals
import app.panel.dashboard.data.model.HomeworkDay
import app.panel.dashboard.data.model.HomeworkList
import app.panel.dashboard.data.model.MessageFolder
import app.panel.dashboard.data.model.Ok
import app.panel.dashboard.data.model.RawGrades
import app.panel.dashboard.data.model.Recipient
import app.panel.dashboard.data.model.Recipients
import app.panel.dashboard.data.model.School
import app.panel.dashboard.data.model.SchoolDocument
import app.panel.dashboard.data.model.SchoolDocuments
import app.panel.dashboard.data.model.SchoolLife
import app.panel.dashboard.data.model.SchoolMessage
import app.panel.dashboard.data.model.SchoolMessages
import app.panel.dashboard.data.model.SchoolSync
import app.panel.dashboard.data.model.StoredGrades
import app.panel.dashboard.data.model.Task
import app.panel.dashboard.data.model.TaskResult
import app.panel.dashboard.domain.PeriodInfo
import app.panel.dashboard.domain.periodsOf
import app.panel.dashboard.domain.rawFromStored
import java.net.URLEncoder
import java.time.LocalDate
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.add
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray

fun query(vararg parameters: Pair<String, Any?>): String {
    val parts = parameters.mapNotNull { (key, value) -> value?.let { "$key=${encode(it.toString())}" } }
    return if (parts.isEmpty()) "" else parts.joinToString("&", prefix = "?")
}

fun encode(value: String): String = URLEncoder.encode(value, "UTF-8").replace("+", "%20")

/** Notes lues, et l'erreur de l'école si ce sont celles de la dernière synchronisation. */
class LoadedGrades(val raw: RawGrades, val staleBecause: ApiException?)

/** Données scolaires : École Directe et Pronote ont les mêmes adresses et le même format. */
class SchoolRepository(private val api: PanelApi, private val integrations: IntegrationsRepository) {
    val source get() = integrations.value.source
    private val base get() = "/api/${source.id}"

    /** Dernières périodes connues, pour ranger les notes synchronisées. */
    private var periods = emptyList<PeriodInfo>()

    /** Une session d'école expirée ouvre la reconnexion. */
    suspend fun <T> guarded(run: suspend () -> T): T = try {
        run()
    } catch (error: ApiException) {
        if (error.isSchoolReauth) integrations.markReauth()
        throw error
    }

    suspend fun grades(): LoadedGrades = try {
        val live = guarded { api.get<RawGrades>("$base/notes") }
        periods = periodsOf(live)
        LoadedGrades(live, null)
    } catch (error: ApiException) {
        if (error.isSchoolReauth) throw error
        val stored = guarded { api.get<StoredGrades>("$base/grades") }
        LoadedGrades(rawFromStored(stored.grades, periods), error)
    }

    suspend fun goals(student: Long): List<GradeGoal> = api.get<GradeGoals>("$base/goals/$student").goals

    suspend fun saveGoal(student: Long, goal: GradeGoal) {
        api.put<Ok>(
            "$base/goals/$student",
            buildJsonObject {
                put("period", goal.period)
                put("subject", goal.subject)
                put("target", goal.target)
                put("coef", goal.coef)
                goal.tests?.let { put("tests", it) }
            },
        )
    }

    suspend fun deleteGoal(student: Long, period: String, subject: String) {
        api.delete<Ok>("$base/goals/$student${query("period" to period, "subject" to subject)}")
    }

    suspend fun homework() = guarded { api.read<HomeworkList>("$base/homework") }

    suspend fun homeworkDay(date: LocalDate): HomeworkDay = guarded { api.get("$base/homework/$date") }

    /** Par paquets : l'API en accepte vingt à la fois. */
    suspend fun setHomeworkDone(changes: Map<Long, Boolean>, to: School = source) = guarded {
        for (batch in changes.entries.chunked(20)) {
            api.put<Ok>(
                "/api/${to.id}/homework/done",
                buildJsonObject {
                    putJsonArray("done") { batch.filter { it.value }.forEach { add(it.key) } }
                    putJsonArray("notDone") { batch.filterNot { it.value }.forEach { add(it.key) } }
                },
            )
        }
    }

    /** Tâche dérivée d'un devoir, créée au besoin : elle porte son créneau dans Google Agenda. */
    suspend fun derivedTask(id: Long, date: LocalDate, subject: String): Task = guarded {
        api.post<TaskResult>(
            "$base/homework/$id/task",
            buildJsonObject {
                put("date", date.toString())
                put("subject", subject)
            },
        ).task
    }

    suspend fun courses(start: LocalDate, end: LocalDate): List<Course> = guarded {
        api.get<Courses>("$base/timetable/courses${query("start" to start, "end" to end)}").courses
    }

    suspend fun schoolLife(): SchoolLife = guarded { api.get("$base/schoollife") }

    suspend fun documents(year: String? = null): SchoolDocuments = guarded { api.get("$base/documents${query("year" to year)}") }

    // --- Messagerie ---

    suspend fun messages(folder: String, classeur: Long = 0): SchoolMessages =
        guarded { api.get("$base/messages${query("folder" to folder, "classeur" to classeur)}") }

    suspend fun message(id: Long, sent: Boolean): SchoolMessage =
        guarded { api.get("$base/messages/$id${query("mode" to if (sent) "expediteur" else "destinataire")}") }

    /** `action` : unread, archive, unarchive ou delete. */
    suspend fun changeMessages(action: String, ids: List<Long>) = guarded {
        api.post<Ok>("$base/messages/$action", buildJsonObject { putJsonArray("ids") { ids.forEach { add(it) } } })
    }

    suspend fun moveMessages(ids: List<Long>, folder: Long) = guarded {
        api.post<Ok>(
            "$base/messages/move",
            buildJsonObject {
                putJsonArray("ids") { ids.forEach { add(it) } }
                put("folderId", folder)
            },
        )
    }

    suspend fun createFolder(name: String) = guarded {
        api.post<CreatedFolder>("$base/folders", buildJsonObject { put("name", name) })
    }

    suspend fun renameFolder(id: Long, name: String) = guarded {
        api.patch<Ok>("$base/folders/$id", buildJsonObject { put("name", name) })
    }

    suspend fun deleteFolder(id: Long) = guarded { api.delete<Ok>("$base/folders/$id") }

    suspend fun recipients(): List<Recipient> = guarded { api.get<Recipients>("$base/messages/recipients").recipients }

    suspend fun sendMessage(to: List<Recipient>, subject: String, body: String) = guarded {
        api.post<Ok>(
            "$base/messages/send",
            buildJsonObject {
                putJsonArray("recipients") {
                    to.forEach {
                        addJsonObject {
                            put("type", it.type)
                            put("id", it.id)
                        }
                    }
                }
                put("subject", subject)
                put("body", body)
            },
        )
    }

    fun filePath(file: SchoolDocument, homework: Long? = null) =
        "$base/files/${encode(file.type)}/${encode(file.id)}${query("idDevoir" to homework, "name" to file.libelle)}"

    suspend fun sync() = guarded { api.post<SchoolSync>("$base/sync") }
}

@Serializable
class CreatedFolder(val folder: MessageFolder)
