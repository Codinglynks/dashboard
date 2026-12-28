import Foundation
import Testing
@testable import Panel

/// Chaque réponse enregistrée de l'API se lit avec le modèle Swift qui lui correspond.
struct ContractTests {
    private static var models: [(String, any Decodable.Type)] { [
        ("/api/auth/session", SessionInfo.self),
        ("/api/auth/config", AuthConfig.self),
        ("/api/auth/invitation/.*", InvitationInfo.self),
        ("/api/account", AccountInfo.self),
        ("/api/settings", TimeSettings.self),
        ("/api/google/status", GoogleStatus.self),
        ("/api/(ecoledirecte|pronote)/status", SchoolStatus.self),
        ("/api/ai", AiSettingsResponse.self),
        ("/api/ai/models.*", AiModels.self),
        ("/api/push", PushStatus.self),
        ("/api/onboarding", OnboardingState.self),
        ("/api/announcements.*", Announcements.self),
        ("/api/app/release", ReleaseResponse.self),
        ("/api/tasks", TasksResponse.self),
        ("/api/dashboard/today", TodayView.self),
        ("/api/dashboard/(today|week)/slots.*", Part<FreeSlots>.self),
        ("/api/dashboard/week/travel.*", Part<[Travel]>.self),
        ("/api/dashboard/week\\?.*", WeekView.self),
        ("/api/calendar/suggestions.*", Suggestions.self),
        ("/api/calendar/free-slots.*", FreeSlots.self),
        ("/api/calendar/cancelled-courses.*", CalendarEvents.self),
        ("/api/revision/availability.*", RevisionAvailability.self),
        ("/api/ecoledirecte/timetable/courses.*", Courses.self),
        ("/api/ecoledirecte/homework", HomeworkList.self),
        ("/api/ecoledirecte/homework/.*", HomeworkDay.self),
        ("/api/ecoledirecte/notes", RawGrades.self),
        ("/api/ecoledirecte/grades", StoredGrades.self),
        ("/api/ecoledirecte/goals/.*", GradeGoals.self),
        ("/api/ecoledirecte/schoollife", SchoolLife.self),
        ("/api/ecoledirecte/documents.*", SchoolDocuments.self),
        ("/api/ecoledirecte/messages/recipients", Recipients.self),
        ("/api/ecoledirecte/messages\\?.*", SchoolMessages.self),
        ("/api/ecoledirecte/messages/\\d+.*", SchoolMessage.self),
        ("/api/gmail/threads\\?.*", Mailbox.self),
        ("/api/gmail/threads/.*", MailThreadDetail.self),
    ] }

    @Test func toutesLesReponsesSeLisent() throws {
        var unknown: [String] = []
        for (key, body) in TestData.responses {
            let path = String(key.trimmingPrefix("GET "))
            let model = try Self.models.first { try Regex($0.0).wholeMatch(in: path) != nil }?.1
            guard let model else {
                unknown.append(path)
                continue
            }
            #expect(throws: Never.self, "\(path)") { try JSONDecoder().decode(model, from: body) }
        }
        // Le fil d'activité d'École Directe n'est pas repris par l'application.
        #expect(unknown == ["/api/ecoledirecte/timeline"])
    }

    @Test func lesChampsUtilesSontBienRemplis() throws {
        let status: SchoolStatus = try TestData.body("/api/ecoledirecte/status")
        #expect(status.students.map(\.name) == ["Camille Martin", "Léo Martin"])
        let push: PushStatus = try TestData.body("/api/push")
        #expect(push.settings.grades)
        let grades: RawGrades = try TestData.body("/api/ecoledirecte/notes")
        #expect(grades.notes.first?.valeur == "15,5")
        let session: SessionInfo = try TestData.body("/api/auth/session")
        #expect(session.authenticated && session.user?.displayName.isEmpty == false)
        let google: GoogleStatus = try TestData.body("/api/google/status")
        #expect(google.features.modify)
    }

    @Test func lesChampsMalTypesDEcoleDirectePassent() throws {
        let json = #"{"id":"12","matiere":3,"interrogation":"1","aFaire":"","contenuDeSeance":[]}"#
        let subject = try JSONDecoder().decode(DaySubject.self, from: Data(json.utf8))
        #expect(subject == DaySubject(id: 12, matiere: "3", interrogation: true))
        let message = try JSONDecoder().decode(SchoolMessage.self, from: Data(#"{"id":4.0,"canAnswer":"true","to":null}"#.utf8))
        #expect(message == SchoolMessage(id: 4, read: true, canAnswer: true))
    }

    @Test func uneValeurInconnueNArretePasLaPage() throws {
        let task = try JSONDecoder().decode(
            PlannerTask.self,
            from: Data(#"{"id":"a","title":"Tâche","priority":"extreme","status":null}"#.utf8)
        )
        #expect(task == PlannerTask(id: "a", title: "Tâche"))
        let onboarding = try JSONDecoder().decode(
            OnboardingState.self,
            from: Data(#"{"status":"pending","step":"later","skipped":["ed","x"]}"#.utf8)
        )
        #expect(onboarding == OnboardingState(status: "pending", step: nil, skipped: [.school]))
        #expect(throws: DecodingError.self) { try JSONDecoder().decode(PlannerTask.self, from: Data(#"{"id":"a"}"#.utf8)) }
    }
}
