package app.panel.dashboard.data

import app.panel.dashboard.TestData
import app.panel.dashboard.data.api.PanelJson
import app.panel.dashboard.data.model.*
import kotlinx.serialization.KSerializer
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.serializer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Chaque réponse enregistrée de l'API se lit avec le modèle Kotlin qui lui correspond. */
class ContractTest {
    private val models: List<Pair<Regex, KSerializer<*>>> = listOf(
        "/api/auth/session" to serializer<SessionInfo>(),
        "/api/auth/config" to serializer<AuthConfig>(),
        "/api/auth/invitation/.*" to serializer<InvitationInfo>(),
        "/api/account" to serializer<AccountInfo>(),
        "/api/account/trusted-devices" to serializer<TrustedDevices>(),
        "/api/settings" to serializer<TimeSettings>(),
        "/api/google/status" to serializer<GoogleStatus>(),
        "/api/(ecoledirecte|pronote)/status" to serializer<SchoolStatus>(),
        "/api/ai" to serializer<AiSettingsResponse>(),
        "/api/ai/models.*" to serializer<AiModels>(),
        "/api/push" to serializer<PushStatus>(),
        "/api/onboarding" to serializer<OnboardingState>(),
        "/api/announcements.*" to serializer<Announcements>(),
        "/api/app/release" to serializer<ReleaseResponse>(),
        "/api/tasks" to serializer<TasksResponse>(),
        "/api/dashboard/today" to serializer<TodayView>(),
        "/api/dashboard/(today|week)/slots.*" to serializer<Section<FreeSlots>>(),
        "/api/dashboard/week/travel.*" to serializer<Section<List<Travel>>>(),
        "/api/dashboard/week\\?.*" to serializer<WeekView>(),
        "/api/calendar/suggestions.*" to serializer<Suggestions>(),
        "/api/calendar/free-slots.*" to serializer<FreeSlots>(),
        "/api/calendar/cancelled-courses.*" to serializer<CalendarEvents>(),
        "/api/revision/availability.*" to serializer<RevisionAvailability>(),
        "/api/ecoledirecte/timetable/courses.*" to serializer<Courses>(),
        "/api/ecoledirecte/homework" to serializer<HomeworkList>(),
        "/api/ecoledirecte/homework/.*" to serializer<HomeworkDay>(),
        "/api/ecoledirecte/notes" to serializer<RawGrades>(),
        "/api/ecoledirecte/grades" to serializer<StoredGrades>(),
        "/api/ecoledirecte/goals/.*" to serializer<GradeGoals>(),
        "/api/ecoledirecte/schoollife" to serializer<SchoolLife>(),
        "/api/ecoledirecte/documents.*" to serializer<SchoolDocuments>(),
        "/api/ecoledirecte/messages/recipients" to serializer<Recipients>(),
        "/api/ecoledirecte/messages\\?.*" to serializer<SchoolMessages>(),
        "/api/ecoledirecte/messages/\\d+.*" to serializer<SchoolMessage>(),
        "/api/gmail/threads\\?.*" to serializer<Mailbox>(),
        "/api/gmail/threads/.*" to serializer<MailThreadDetail>(),
        "POST /api/admin/unlock" to serializer<AdminUnlock>(),
        "/api/admin/users" to serializer<AdminUsers>(),
        "/api/admin/invitations" to serializer<AdminInvitations>(),
        "/api/admin/announcements" to serializer<AdminAnnouncements>(),
        "/api/admin/logs.*" to serializer<LogPage>(),
        "/api/admin/audit.*" to serializer<AuditLog>(),
        "/api/admin/sync-status" to serializer<SyncStatuses>(),
        "/api/admin/android-minimum" to serializer<AndroidMinimum>(),
    ).map { (path, model) -> Regex(path) to model }

    @Test
    fun `toutes les reponses se lisent`() {
        val unknown = mutableListOf<String>()
        for ((key, response) in TestData.fixtures.getValue("responses").jsonObject) {
            val path = key.removePrefix("GET ")
            val model = models.find { it.first.matches(path) }?.second
            if (model == null) {
                unknown += path
                continue
            }
            try {
                PanelJson.decodeFromJsonElement(model, response.jsonObject.getValue("body"))
            } catch (error: Exception) {
                throw AssertionError(path, error)
            }
        }
        // Le fil d'activité d'École Directe n'est pas repris par l'application.
        assertEquals(listOf("/api/ecoledirecte/timeline"), unknown)
    }

    @Test
    fun `les champs utiles sont bien remplis`() {
        val status = PanelJson.decodeFromJsonElement(serializer<SchoolStatus>(), TestData.body("/api/ecoledirecte/status"))
        assertEquals(listOf("Camille Martin", "Léo Martin"), status.students.map { it.name })
        val push = PanelJson.decodeFromJsonElement(serializer<PushStatus>(), TestData.body("/api/push"))
        assertTrue(TestData.body("/api/push").toString(), push.settings.grades)
        val grades = PanelJson.decodeFromJsonElement(serializer<RawGrades>(), TestData.body("/api/ecoledirecte/notes"))
        assertEquals("15,5", grades.notes.first().valeur)
    }

    @Test
    fun `les champs mal types d Ecole Directe passent`() {
        val json = """{"id":"12","matiere":3,"interrogation":"1","aFaire":"","contenuDeSeance":[]}"""
        val subject = PanelJson.decodeFromString(serializer<DaySubject>(), json)
        assertEquals(DaySubject(id = 12, matiere = "3", interrogation = true), subject)
    }
}
