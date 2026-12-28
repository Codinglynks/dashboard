import Foundation

/* Blocs de l'agenda : calculés ici, hors des vues, à partir des semaines lues. */

enum AgendaLayer: String, CaseIterable, Identifiable, Sendable {
    case courses, event, slot, task

    var id: String { rawValue }

    var label: String {
        switch self {
        case .courses: "Cours"
        case .event: "Agenda Google"
        case .slot: "Créneaux libres"
        case .task: "Tâches planifiées"
        }
    }
}

/// Couches qui ont un sens avec les comptes reliés, et celles qui sont affichées : cours, agenda Google et tâches
/// d'office ; avec une école, les créneaux libres rempliraient les trous.
struct AgendaLayers: Equatable, Sendable {
    let available: [AgendaLayer]
    let shown: Set<AgendaLayer>
    let canPlan: Bool
    let coursesReady: Bool

    init(_ linked: Integrations, chosen: [String: Bool]) {
        let hasSchool = linked.school.linked
        let hasCalendar = linked.google.hasCalendar
        let layers = AgendaLayer.allCases.filter { layer in
            switch layer {
            case .courses: hasSchool
            case .event: hasCalendar
            // Sans Google Agenda, les créneaux libres sont calculés avec les cours.
            case .slot: hasSchool || hasCalendar
            case .task: true
            }
        }
        available = layers
        shown = Set(layers.filter { chosen[$0.id] ?? ($0 != .slot || !hasSchool) })
        canPlan = linked.google.canPlan
        coursesReady = linked.schoolReady
    }
}

enum BlockKind: Sendable {
    case course, event, slot, task, travel

    var label: String {
        switch self {
        case .course: "Cours"
        case .event: "Agenda Google"
        case .slot: "Créneau libre"
        case .task: "Tâche planifiée"
        case .travel: "Temps de trajet"
        }
    }
}

/// Jour et heure lus sur une horloge (`LocalDateTime` d'Android).
struct WallTime: Equatable, Hashable, Sendable {
    let day: Day
    let time: ClockTime

    init(day: Day, time: ClockTime) {
        self.day = day
        self.time = time
    }

    init(_ iso: String, _ zone: TimeZone) {
        let date = instantOf(iso)
        self.init(day: date.day(in: zone), time: date.time(in: zone))
    }

    /// Heure d'un cours : « AAAA-MM-JJ HH:MM », à l'heure de l'établissement.
    init?(course value: String) {
        guard let day = dateOf(value), let time = ClockTime(value.dropFirst(11).prefix(5)) else { return nil }
        self.init(day: day, time: time)
    }

    /// Minutes depuis minuit, ramenées aux limites de ce jour-là.
    func minutes(on day: Day) -> Int {
        if self.day < day { return 0 }
        return self.day > day ? 24 * 60 : time.minutes
    }
}

/// Un bloc de la grille, ou un évènement de la journée entière.
struct AgendaBlock: Equatable, Identifiable, Sendable {
    let id: String
    let kind: BlockKind
    let title: String
    let start: WallTime
    let end: WallTime
    var isAllDay = false
    var course: Course?
    var event: CalendarEvent?
    var task: PlannerTask?
    var travel: Travel?

    var name: String { course == nil ? title : subjectTitle(title) }

    var isCancelled: Bool { course?.isAnnule == true }

    var state: String? {
        if isCancelled { return "Annulé" }
        return course?.isModifie == true ? "Modifié" : nil
    }

    var room: String? { course?.salle.nonBlank }

    var hours: String { isAllDay ? "Journée" : "\(fmtTime(start.time)) – \(fmtTime(end.time))" }

    /// « Mathématiques, Cours, 08:00 – 09:00, B12 »
    var spoken: String { [name, kind.label, state, hours, room].compactMap(\.self).joined(separator: ", ") }

    /// Dernier jour d'un évènement de plusieurs journées.
    var lastDay: Day { isAllDay ? end.day - 1 : start.day }
}

/// Une semaine lue : chaque source arrive et peut échouer de son côté.
struct WeekData: Equatable, Sendable {
    var view: WeekView?
    var error: String?
    var courses: [Course]?
    var coursesError: String?
    var slots: FreeSlots?
    var slotsError: String?
    var travel: [Travel] = []
    /// Cours annulés encore présents dans Google Agenda.
    var cancelled: [CalendarEvent] = []

    /// Blocs de la semaine, selon les couches affichées. `sessions` : séances de révision de la page.
    func blocks(_ layers: Set<AgendaLayer>, _ sessions: [PlannerTask], _ zone: TimeZone) -> [AgendaBlock] {
        var blocks: [AgendaBlock] = []
        if layers.contains(.courses) { blocks += courseBlocks }

        let planned = view?.scheduledTasks ?? []
        let sessionIds = Set(sessions.map(\.id))
        var sessionEvents: [String: CalendarEvent] = [:]
        var drawn: Set<String> = []
        for event in view?.events.data ?? [] {
            // Une séance se dessine une fois, à l'heure de Panel ; supprimée de Panel, son événement est ordinaire.
            if let id = event.taskId, event.planId != nil, sessionIds.contains(id) {
                sessionEvents[id] = event
                continue
            }
            if event.allDay {
                if layers.contains(.event), let block = allDayBlock(event) { blocks.append(block) }
                continue
            }
            if let id = event.taskId { drawn.insert(id) }
            let isTask = event.taskId != nil && event.planId == nil
            guard layers.contains(isTask ? .task : .event) else { continue }
            blocks.append(AgendaBlock(
                id: "e\(event.id)",
                kind: isTask ? .task : .event,
                title: event.title,
                start: WallTime(event.start, zone),
                end: WallTime(event.end, zone),
                event: event,
                task: planned.first { $0.id == event.taskId }
            ))
        }

        if layers.contains(.task) {
            for task in planned.filter({ $0.planId == nil }) + sessions where !drawn.contains(task.id) {
                guard let start = task.scheduledStart, let end = task.scheduledEnd else { continue }
                blocks.append(AgendaBlock(
                    id: "t\(task.id)",
                    kind: .task,
                    title: task.title,
                    start: WallTime(start, zone),
                    end: WallTime(end, zone),
                    event: sessionEvents[task.id],
                    task: task
                ))
            }
        }
        if layers.contains(.event) {
            blocks += travel.map { trip in
                AgendaBlock(
                    id: "v\(trip.start)", kind: .travel, title: "Trajet", start: WallTime(trip.start, zone),
                    end: WallTime(trip.end, zone), travel: trip
                )
            }
        }
        if layers.contains(.slot) {
            blocks += (slots?.slots ?? []).map { slot in
                AgendaBlock(
                    id: "s\(slot.start)", kind: .slot, title: "Créneau libre", start: WallTime(slot.start, zone),
                    end: WallTime(slot.end, zone)
                )
            }
        }
        return blocks
    }

    private var courseBlocks: [AgendaBlock] {
        (courses ?? []).compactMap { course in
            guard let start = WallTime(course: course.startDate), let end = WallTime(course: course.endDate)
            else { return nil }
            return AgendaBlock(
                id: "c\(course.id)-\(course.startDate)", kind: .course, title: course.subject, start: start, end: end,
                course: course
            )
        }
    }

    /// Google donne alors des jours ; celui de fin n'est pas compris.
    private func allDayBlock(_ event: CalendarEvent) -> AgendaBlock? {
        guard let first = dateOf(event.start) else { return nil }
        let end = max(first + 1, dateOf(event.end) ?? first)
        return AgendaBlock(
            id: "e\(event.id)", kind: .event, title: event.title, start: WallTime(day: first, time: .midnight),
            end: WallTime(day: end, time: .midnight), isAllDay: true, event: event
        )
    }
}

/// Bloc placé dans la colonne de son jour.
struct PlacedBlock: Equatable, Identifiable, Sendable {
    let block: AgendaBlock
    let span: DaySpan
    let lane: Lane

    var id: String { block.id }
}

/// Colonne d'un jour.
struct AgendaDay: Equatable, Identifiable, Sendable {
    /// Hauteur minimale d'un bloc très court, pour rester lisible et facile à toucher.
    private static let minMinutes = 24

    let day: Day
    let allDay: [AgendaBlock]
    let blocks: [PlacedBlock]

    var id: Int { day.number }

    var isEmpty: Bool { allDay.isEmpty && blocks.isEmpty }

    init(_ day: Day, _ blocks: [AgendaBlock]) {
        let here = blocks
            .filter { !$0.isAllDay }
            .compactMap { Self.span($0, on: day) }
            .sorted { ($0.span.start, -$0.span.end) < ($1.span.start, -$1.span.end) }
        // Un créneau libre est un fond : il ne pousse pas les autres blocs.
        let slots = here.filter { $0.block.kind == .slot }
        let others = here.filter { $0.block.kind != .slot }
        let places = lanes(others.map { $0.span })
        var placed = slots.map { PlacedBlock(block: $0.block, span: $0.span, lane: Lane(index: 0, count: 1)) }
        for (item, lane) in zip(others, places) {
            placed.append(PlacedBlock(block: item.block, span: item.span, lane: lane))
        }
        self.day = day
        self.blocks = placed
        allDay = blocks.filter { $0.isAllDay && $0.start.day <= day && day < $0.end.day }
    }

    private static func span(_ block: AgendaBlock, on day: Day) -> (block: AgendaBlock, span: DaySpan)? {
        let start = block.start.minutes(on: day)
        let end = block.end.minutes(on: day)
        guard end > start else { return nil }
        return (block, DaySpan(start: start, end: max(end, start + minMinutes)))
    }
}

func mondaysOf(_ days: [Day]) -> [Day] {
    var mondays: [Day] = []
    for day in days {
        let monday = mondayOf(day)
        if !mondays.contains(monday) { mondays.append(monday) }
    }
    return mondays
}

/// « Lundi 4 janvier », « Janvier 2027 » ou « Décembre – janvier 2027 ».
func periodTitle(_ days: [Day]) -> String {
    guard let first = days.first, let last = days.last else { return "" }
    if days.count == 1 { return capitalized(fmtDayLong(first)) }
    let end = monthAndYear(last)
    if first.month == last.month { return capitalized(end) }
    let start = monthAndYear(first).prefix { $0 != " " }
    return capitalized("\(start) – \(end)")
}

/// « janvier 2027 »
private func monthAndYear(_ day: Day) -> String { String(fmtDate(day).drop { $0 != " " }.dropFirst()) }
