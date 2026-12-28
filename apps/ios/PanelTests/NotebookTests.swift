import Foundation
import Testing
@testable import Panel

struct NotebookTests {
    private let today = Day(2027, 1, 4)
    private let day = Day(2027, 1, 6)

    private func homework(_ id: Int, isHomework: Bool = true) -> HomeworkItem {
        HomeworkItem(id: id, ref: "1201:\(id)", date: day, subject: "MATHS", subjectCode: "MATHS", isHomework: isHomework)
    }

    private func keys(_ tasks: [PlannerTask]) -> [String]? {
        mergeNotebook([day: [homework(1), homework(2)]], tasks, defaultZone, today)[day]?.map(\.id)
    }

    @Test func uneTacheLieeSuitSonDevoirLesAutresFinissentLaJourneeParPriorite() {
        let tasks = [
            PlannerTask(id: "low", title: "Basse", priority: .low, dueAt: "2027-01-06T10:00:00Z"),
            PlannerTask(id: "urgent", title: "Urgente", priority: .urgent, dueAt: "2027-01-06T10:00:00Z"),
            PlannerTask(id: "linked", title: "Liée", linkedRef: "1201:1", linkedDate: "2027-01-06"),
        ]
        #expect(keys(tasks) == ["h1", "tlinked", "h2", "turgent", "tlow"])
    }

    @Test func lesTachesDeriveesDUnDevoirNeSAffichentPas() {
        let due = "2027-01-06T10:00:00Z"
        let derived = PlannerTask(id: "d", title: "Planifié", dueAt: due, source: "ecoledirecte", sourceRef: "1201:1")
        let imported = PlannerTask(id: "i", title: "Importée", dueAt: due, sourceRef: "1201:2")
        #expect(keys([derived, imported]) == ["h1", "h2"])
    }

    @Test func jourDUneTache() {
        let date = { (task: PlannerTask) in notebookDate(task, defaultZone, today) }
        #expect(date(PlannerTask(id: "a", title: "Sans échéance")) == today)
        // 23 h 30 UTC : le lendemain à Paris.
        #expect(date(PlannerTask(id: "b", title: "", dueAt: "2027-01-09T23:30:00Z")) == Day(2027, 1, 10))
        let done = PlannerTask(id: "c", title: "", status: .done, completedAt: "2027-01-02T10:00:00Z")
        #expect(date(done) == Day(2027, 1, 2))
        let session = PlannerTask(
            id: "d", title: "", scheduledStart: "2027-01-05T16:30:00Z", linkedRef: "1201:1", linkedDate: "2027-01-12", planId: "p"
        )
        #expect(date(session) == Day(2027, 1, 5))
    }

    @Test func ceQueGoogleAgendaNAPasRecu() {
        var session = PlannerTask(id: "s", title: "", planId: "p", calendarState: "synced")
        #expect(calendarGaps("1201:1", [session], []) == nil)
        session.calendarState = "pending"
        var sent = session
        sent.calendarEventId = "e"
        let removals = ["1201:1", "1201:9"].map { RevisionRemoval(id: $0, homeworkRef: $0, start: "2027-01-05T16:30:00Z") }
        let gaps = calendarGaps("1201:1", [session, sent], removals)
        #expect(gaps == CalendarGaps(missing: 1, outdated: 1, removals: 1))
        #expect(gaps?.text == "1 séance n’est pas ajoutée, 1 séance n’est pas à jour, 1 séance supprimée y est encore")
    }

    @Test func contenusDeLEcole() {
        let encoded = Data("<p>Exercice <b>12</b></p><script>alert(1)</script>".utf8).base64EncodedString()
        #expect(decodeSchoolHtml(encoded) == "<p>Exercice <b>12</b></p>")
        #expect(subjectTitle("SCIENCES VIE & TERRE") == "Sciences Vie & Terre")
        #expect(subjectTitle("EPS") == "EPS")
        #expect(sameCourse("", "HISTOIRE-GEOGRAPHIE", "", "Histoire-Géographie EMC"))
    }

    @Test func prechargement() {
        #expect(warmupWeeks(Day(2027, 1, 6)).map(\.description) == [
            "2026-12-28", "2027-01-04", "2027-01-11", "2027-01-18", "2027-01-25",
        ])
        let days = warmupHomeworkDays(Day(2027, 1, 6), [Day(2027, 1, 20), Day(2027, 1, 7)])
        #expect(days.map(\.day) == [7, 20, 4, 5, 6, 8, 9])
        #expect(warmupDue(nil, 0) && warmupDue(10, 5) && warmupDue(0, warmupInterval) && !warmupDue(0, 1000))
    }
}
