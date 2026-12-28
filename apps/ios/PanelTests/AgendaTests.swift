import Foundation
import Testing
@testable import Panel

struct AgendaTests {
    private let monday = Day(2027, 1, 4)
    private let all = Set(AgendaLayer.allCases)

    private func week(_ events: [CalendarEvent] = [], tasks: [PlannerTask] = [], courses: [Course] = []) -> WeekData {
        WeekData(
            view: WeekView(from: "", to: "", events: Part(ok: true, data: events), scheduledTasks: tasks), courses: courses
        )
    }

    private func course(_ id: Int, _ start: String, _ end: String) -> Course {
        Course(id: id, matiere: "MATHS", startDate: "2027-01-04 \(start)", endDate: "2027-01-04 \(end)")
    }

    @Test("une séance de révision se dessine une fois, à l'heure de Panel")
    func session() {
        let session = PlannerTask(
            id: "s", title: "Révision", scheduledStart: "2027-01-04T17:00:00Z", scheduledEnd: "2027-01-04T17:30:00Z",
            planId: "p"
        )
        let event = CalendarEvent(
            id: "g", title: "Révision", start: "2027-01-04T16:00:00Z", end: "2027-01-04T16:30:00Z", taskId: "s", planId: "p"
        )
        let blocks = week([event]).blocks(all, [session], defaultZone)
        #expect(blocks.map(\.id) == ["ts"])
        #expect(blocks.first?.hours == "18:00 – 18:30")
        #expect(blocks.first?.event == event)
        // Supprimée de Panel : l'événement redevient ordinaire.
        #expect(week([event]).blocks(all, [], defaultZone).map(\.kind) == [.event])
    }

    @Test("une tâche déjà dans Google Agenda n'est pas doublée")
    func task() {
        let task = PlannerTask(
            id: "t", title: "Exposé", scheduledStart: "2027-01-04T17:00:00Z", scheduledEnd: "2027-01-04T18:00:00Z"
        )
        let event = CalendarEvent(
            id: "g", title: "Exposé", start: "2027-01-04T17:00:00Z", end: "2027-01-04T18:00:00Z", taskId: "t"
        )
        #expect(week([event], tasks: [task]).blocks(all, [], defaultZone).map(\.id) == ["eg"])
        #expect(week(tasks: [task]).blocks(all, [], defaultZone).map(\.id) == ["tt"])
        #expect(week([event], tasks: [task]).blocks([.event], [], defaultZone).isEmpty)
    }

    @Test("un évènement de la journée entière reste au-dessus de la grille")
    func allDay() {
        let event = CalendarEvent(id: "g", title: "Vacances", start: "2027-01-04", end: "2027-01-06", allDay: true)
        let blocks = week([event]).blocks(all, [], defaultZone)
        let days = (0..<3).map { AgendaDay(monday + $0, blocks) }
        #expect(days.map(\.allDay.count) == [1, 1, 0])
        #expect(days.allSatisfy(\.blocks.isEmpty))
        #expect(blocks.first?.lastDay == monday + 1)
    }

    @Test("les blocs qui se chevauchent se partagent la largeur, un bloc court reste lisible")
    func lanes() {
        let courses = [course(1, "08:00", "09:00"), course(2, "08:30", "09:30"), course(3, "10:00", "10:05")]
        let day = AgendaDay(monday, week(courses: courses).blocks(all, [], defaultZone))
        #expect(day.blocks.map(\.lane) == [Lane(index: 0, count: 2), Lane(index: 1, count: 2), Lane(index: 0, count: 1)])
        #expect(day.blocks.last?.span == DaySpan(start: 600, end: 624))
        #expect(AgendaDay(monday + 1, week(courses: courses).blocks(all, [], defaultZone)).isEmpty)
    }

    @Test("titre de la période")
    func title() {
        #expect(periodTitle([monday]) == "Lundi 4 janvier")
        #expect(periodTitle((0..<7).map { monday + $0 }) == "Janvier 2027")
        #expect(periodTitle((0..<7).map { Day(2026, 12, 28) + $0 }) == "Décembre – janvier 2027")
        #expect(mondaysOf((-1..<2).map { monday + $0 }) == [Day(2026, 12, 28), monday])
    }

    @Test("« À venir » garde les tâches en retard et ignore les séances sans devoir")
    func upcoming() {
        let late = NotebookItem.task(TaskItem(task: PlannerTask(id: "a", title: "Rendre le livre")))
        let homework = { (id: Int, isHomework: Bool) in
            NotebookItem.homework(HomeworkItem(
                id: id, ref: "1:\(id)", date: monday, subject: "MATHS", subjectCode: "MATHS", isHomework: isHomework
            ))
        }
        let notebook = [
            monday - 2: [late, homework(1, true)], monday: [homework(2, true)], monday + 1: [homework(3, false)],
        ]
        let work = UpcomingWork(notebook, monday)
        #expect(work.late == [late])
        #expect(work.coming.map(\.date) == [monday])
        #expect(remainingText(notebook, monday) == "1 élément à faire")
        #expect(remainingText([:], monday) == "Rien à faire pour le moment")
    }
}
