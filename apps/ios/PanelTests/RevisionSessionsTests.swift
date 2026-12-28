import Foundation
import Testing
@testable import Panel

struct RevisionSessionsTests {
    private let exam = Day(2027, 1, 12)
    private let now = instantOf("2027-01-04T06:00:00Z").millis
    private let availability = RevisionAvailability(
        timezone: "Europe/Paris",
        slots: (4...11).map { day in
            Slot(start: "2027-01-\(padded(day))T16:00:00Z", end: "2027-01-\(padded(day))T20:00:00Z")
        },
        busy: [BusyTime(start: "2027-01-05T08:00:00Z", end: "2027-01-05T09:00:00Z", kind: "course", label: "FRANCAIS")]
    )

    private func task(_ id: String, _ start: String, _ status: TaskStatus = .todo) -> PlannerTask {
        PlannerTask(
            id: id,
            title: "Réviser",
            description: "Objectif \(id)",
            status: status,
            scheduledStart: start,
            scheduledEnd: instantOf(start).adding(minutes: 45).iso,
            planId: "p"
        )
    }

    @Test func uneSeanceRegleeALaMainNeBougePas() throws {
        let first = arrange([], exam, availability, now: now)
        #expect(first.rows.count == 3)
        var moved = try #require(first.rows.first)
        moved.time = ClockTime(20, 0)
        moved.kept = true
        let rows: [SessionRow] = [moved] + first.rows.dropFirst()
        let more = arrange(rows, exam, availability, now: now, count: 5)
        #expect(more.rows.count == 5)
        let same = more.rows.first { $0.key == moved.key }
        #expect(same?.time == ClockTime(20, 0))
    }

    @Test func controleDeplaceLesSeancesFaitesRestentLesAutresGardentLeurIdentite() throws {
        let tasks = [task("b", "2027-01-09T16:00:00Z"), task("a", "2027-01-05T16:00:00Z", .done)]
        let rows = rowsOfPlan(tasks, defaultZone)
        #expect(rows.map(\.key) == ["a", "b"])
        let adapted = adapt(rows, Day(2027, 1, 8), availability, now: now)
        let left = adapted.rows.filter { !$0.isDone }
        #expect(left.count == 1)
        let open = try #require(left.first)
        #expect(open.key == "b")
        #expect(open.objective == "Objectif b")
        #expect(open.date < Day(2027, 1, 8))
    }

    @Test func motifsDeRefus() throws {
        let row = SessionRow(key: "k", date: Day(2027, 1, 5), time: ClockTime(18, 0), minutes: 45, kept: true)
        func problem(_ row: SessionRow, _ change: (inout SessionRow) -> Void = { _ in }) -> String? {
            var changed = row
            change(&changed)
            return rowProblem(changed, [changed], exam, planDate: exam, availability, now: now)
        }
        let duringCourse = problem(row) { $0.time = ClockTime(9, 30) }
        let examDay = problem(row) { $0.date = exam }
        let pastMidnight = problem(row) { $0.time = ClockTime(23, 30) }
        let past = problem(row) { $0.date = Day(2027, 1, 3) }
        #expect(problem(row) == nil)
        #expect(duringCourse == "Vous avez cours à cette heure : FRANCAIS.")
        #expect(examDay == "Choisissez un jour avant le contrôle.")
        #expect(pastMidnight == "La séance doit finir avant minuit.")
        #expect(past == "Cette heure est déjà passée.")
        // Laissée telle quelle : pas revérifiée, même passée.
        let saved = try #require(rowsOfPlan([task("a", "2027-01-03T16:00:00Z")], defaultZone).first)
        let longer = problem(saved) { $0.minutes = 60 }
        #expect(problem(saved) == nil)
        #expect(longer != nil)
    }

    @Test func heureDeDebutDansUnCreneau() throws {
        let slot = Slot(start: "2027-01-05T16:00:00Z", end: "2027-01-05T18:00:00Z")
        let bounds = try #require(startBounds(slot, defaultZone, minutes: 45, now: now))
        #expect(bounds.min == ClockTime(17, 0))
        #expect(bounds.max == ClockTime(18, 15))
        let accepted = startInSlot(slot, defaultZone, ClockTime(17, 30), minutes: 45, now: now)
        #expect(accepted == .at(instantOf("2027-01-05T16:30:00Z")))
        let refused = startInSlot(slot, defaultZone, ClockTime(18, 30), minutes: 45, now: now)
        #expect(refused == .refused("Choisissez une heure de début entre 17:00 et 18:15."))
        #expect(startBounds(slot, defaultZone, minutes: 150, now: now) == nil)
        #expect(!warmupDue(now - 1000, now))
        #expect(warmupDue(now + 1000, now))
    }
}
