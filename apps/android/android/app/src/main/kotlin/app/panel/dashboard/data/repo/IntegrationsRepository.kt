package app.panel.dashboard.data.repo

import app.panel.dashboard.data.Preferences
import app.panel.dashboard.data.api.ApiException
import app.panel.dashboard.data.api.PanelApi
import app.panel.dashboard.data.model.AuthConfig
import app.panel.dashboard.data.model.GoogleStatus
import app.panel.dashboard.data.model.Ok
import app.panel.dashboard.data.model.School
import app.panel.dashboard.data.model.SchoolStatus
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** Comptes reliés à Panel, partagés par tous les écrans. */
data class Integrations(
    val config: AuthConfig = AuthConfig(),
    val ecoleDirecte: SchoolStatus = SchoolStatus(),
    val pronote: SchoolStatus = SchoolStatus(),
    val google: GoogleStatus = GoogleStatus(),
    /** École affichée : École Directe d'office, Pronote s'il est seul rattaché. */
    val source: School = School.ECOLE_DIRECTE,
) {
    val school get() = if (source == School.PRONOTE) pronote else ecoleDirecte

    /** Élève choisi et session de l'école valide : ses pages peuvent charger. */
    val schoolReady get() = school.linked && !school.needsReauth && school.selectedStudentId != null
    val student get() = school.students.find { it.id == school.selectedStudentId }
}

class IntegrationsRepository(private val api: PanelApi, private val preferences: Preferences) {
    private val current = MutableStateFlow<Integrations?>(null)

    /** Null tant que les statuts n'ont pas été lus. */
    val state = current.asStateFlow()
    val value get() = current.value ?: Integrations()

    fun reset() {
        current.value = null
    }

    suspend fun load(user: String) = coroutineScope {
        val config = async { attempt { api.get<AuthConfig>("/api/auth/config") } }
        val google = async { attempt { api.get<GoogleStatus>("/api/google/status") } }
        reloadSchools(user, config.await(), google.await())
    }

    suspend fun reloadSchools(user: String, config: AuthConfig? = null, google: GoogleStatus? = null) = coroutineScope {
        val ed = async { attempt { api.get<SchoolStatus>("/api/ecoledirecte/status") } }
        // Pronote désactivé sur l'instance : 404, sans objet.
        val pronote = async {
            attempt(missing = SchoolStatus()) { api.get<SchoolStatus>("/api/pronote/status") }
        }
        val edStatus = ed.await()
        val pronoteStatus = pronote.await()
        val previous = value
        val next = previous.copy(
            config = config ?: previous.config,
            google = google ?: previous.google,
            ecoleDirecte = edStatus ?: previous.ecoleDirecte,
            pronote = pronoteStatus ?: previous.pronote,
        )
        val derived = if (!next.ecoleDirecte.linked && next.pronote.linked) School.PRONOTE else School.ECOLE_DIRECTE
        // Statut illisible : ce n'est pas « non rattaché », l'école affichée ne change pas.
        val known = edStatus != null && pronoteStatus != null
        if (known) preferences.setLastSchool(user, derived.id)
        current.value = next.copy(source = if (known) derived else preferences.lastSchool(user)?.let(School::of) ?: derived)
    }

    suspend fun reloadGoogle() {
        val status = api.get<GoogleStatus>("/api/google/status")
        current.update { (it ?: Integrations()).copy(google = status) }
    }

    /** L'école vient de refuser son jeton : la reconnexion est proposée sans attendre le statut. */
    fun markReauth() = current.update { state ->
        when (state?.source) {
            null -> null
            School.PRONOTE -> state.copy(pronote = state.pronote.copy(needsReauth = true))
            School.ECOLE_DIRECTE -> state.copy(ecoleDirecte = state.ecoleDirecte.copy(needsReauth = true))
        }
    }

    suspend fun selectStudent(user: String, id: Long) {
        api.put<Ok>("/api/${value.source.id}/student", buildJsonObject { put("studentId", id) })
        reloadSchools(user)
    }

    private suspend fun <T> attempt(missing: T? = null, run: suspend () -> T): T? = try {
        run()
    } catch (error: ApiException) {
        if (error.status == 404) missing else null
    }
}
