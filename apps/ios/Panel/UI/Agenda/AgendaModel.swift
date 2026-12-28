import Foundation
import Observation

@MainActor
@Observable
final class AgendaWeek {
    fileprivate(set) var data = WeekData() {
        didSet { version += 1 }
    }

    private(set) var version = 0
    /// Lectures en cours.
    fileprivate(set) var reading = 0

    /// Rien à montrer encore : ni agenda, ni cours.
    fileprivate var isAwaited: Bool { reading > 0 && data.view == nil && data.courses == nil }
}

/// Semaines lues par l'agenda. Les blocs d'une page ne sont calculés que lorsque ses données changent.
@MainActor
@Observable
final class AgendaModel {
    private struct PageInputs: Equatable {
        let versions: [Int]
        let layers: Set<AgendaLayer>
        let sessions: [PlannerTask]
        let zone: TimeZone
    }

    private var weeks: [Day: AgendaWeek] = [:]

    @ObservationIgnored private var jobs: [String: Task<Void, Never>] = [:]
    /// Pages déjà calculées, par leurs jours.
    @ObservationIgnored private var pages: [[Day]: (inputs: PageInputs, days: [AgendaDay])] = [:]

    func week(_ monday: Day) -> AgendaWeek? { weeks[monday] }

    func isReading(_ mondays: [Day]) -> Bool { mondays.contains { (weeks[$0]?.reading ?? 0) > 0 } }

    func isAwaited(_ mondays: [Day]) -> Bool { mondays.contains { weeks[$0]?.isAwaited ?? true } }

    func cancelled(_ mondays: [Day]) -> [CalendarEvent] {
        var known: Set<String> = []
        return mondays.flatMap { weeks[$0]?.data.cancelled ?? [] }.filter { known.insert($0.id).inserted }
    }

    func forgetCancelled(_ removed: [String]) {
        for week in weeks.values where week.data.cancelled.contains(where: { removed.contains($0.id) }) {
            week.data.cancelled.removeAll { removed.contains($0.id) }
        }
    }

    // MARK: - Pages

    func page(_ days: [Day], _ layers: AgendaLayers, _ tasks: [PlannerTask], _ zone: TimeZone) -> [AgendaDay] {
        let mondays = mondaysOf(days)
        let sessions = tasks.filter { task in
            guard task.planId != nil, let start = task.scheduledStart else { return false }
            return days.contains(dayOf(start, zone))
        }
        let versions = mondays.map { weeks[$0]?.version ?? -1 }
        let inputs = PageInputs(versions: versions, layers: layers.shown, sessions: sessions, zone: zone)
        if let known = pages[days], known.inputs == inputs { return known.days }

        var blocks: [AgendaBlock] = []
        var places: [String: Int] = [:]
        for block in mondays.flatMap({ weeks[$0]?.data.blocks(layers.shown, sessions, zone) ?? [] }) {
            // À cheval sur deux semaines, il est dans les deux ; une séance n'a son évènement que dans une seule.
            if let place = places[block.id] {
                if blocks[place].event == nil { blocks[place] = block }
            } else {
                places[block.id] = blocks.count
                blocks.append(block)
            }
        }
        let result = days.map { AgendaDay($0, blocks) }
        if pages.count > 24 { pages = [:] }
        pages[days] = (inputs, result)
        return result
    }

    // MARK: - Lecture

    /// Lit ce qui manque pour afficher ces semaines avec ces couches.
    func need(_ mondays: [Day], _ layers: AgendaLayers, _ zone: TimeZone, _ container: AppContainer) {
        for monday in mondays {
            let week = weeks[monday] ?? AgendaWeek()
            if weeks[monday] == nil { weeks[monday] = week }
            once("week", monday, week) {
                await self.attempt(week, \.error) {
                    let view = try await container.api.get("/api/dashboard/week?start=\(monday)", as: WeekView.self)
                    week.data.view = view
                }
            }
            if layers.coursesReady, layers.shown.contains(.courses) {
                once("courses", monday, week) {
                    await self.attempt(week, \.coursesError) {
                        let courses = try await container.school.courses(monday, monday + 6)
                        week.data.courses = courses
                    }
                    if layers.canPlan, (week.data.courses ?? []).contains(where: \.isAnnule) {
                        await quietly { try await self.readCancelled(week, monday, zone, container) }
                    }
                }
            }
            if layers.shown.contains(.slot) {
                once("slots", monday, week) {
                    await self.attempt(week, \.slotsError) {
                        let path = "/api/dashboard/week/slots?start=\(monday)"
                        let part = try await container.api.get(path, as: Part<FreeSlots>.self)
                        week.data.slots = part.data
                        if !part.ok { week.data.slotsError = sectionError(part.error) }
                    }
                }
            }
            if layers.canPlan, layers.shown.contains(.event) {
                once("travel", monday, week) {
                    await quietly {
                        let path = "/api/dashboard/week/travel?start=\(monday)"
                        let part = try await container.api.get(path, as: Part<[Travel]>.self)
                        week.data.travel = part.data ?? []
                    }
                }
            }
        }
    }

    private func readCancelled(
        _ week: AgendaWeek, _ monday: Day, _ zone: TimeZone, _ container: AppContainer
    ) async throws {
        let range = query(["from": monday.start(in: zone).iso, "to": (monday + 7).start(in: zone).iso])
        let answer = try await container.api.get("/api/calendar/cancelled-courses\(range)", as: CalendarEvents.self)
        week.data.cancelled = answer.events
    }

    private func once(_ what: String, _ monday: Day, _ week: AgendaWeek, _ read: @escaping () async -> Void) {
        let key = "\(what):\(monday)"
        guard jobs[key] == nil else { return }
        week.reading += 1
        jobs[key] = Task {
            await read()
            week.reading -= 1
        }
    }

    private func attempt(
        _ week: AgendaWeek, _ error: WritableKeyPath<WeekData, String?>, _ read: () async throws -> Void
    ) async {
        week.data[keyPath: error] = nil
        do {
            try await read()
        } catch let refusal as ApiError {
            week.data[keyPath: error] = refusal.userMessage
        } catch {
            // Lecture abandonnée au profit d'une plus récente.
        }
    }

    /// Relit tout ; ce qui est affiché reste en attendant.
    func reload(_ mondays: [Day], _ layers: AgendaLayers, _ zone: TimeZone, _ container: AppContainer) {
        jobs.values.forEach { $0.cancel() }
        jobs = [:]
        pages = [:]
        weeks = weeks.filter { mondays.contains($0.key) }
        need(mondays, layers, zone, container)
    }

    func refresh(_ mondays: [Day], _ layers: AgendaLayers, _ zone: TimeZone, _ container: AppContainer) async {
        reload(mondays, layers, zone, container)
        let reading = Array(jobs.values)
        await container.planner.syncRevisions(force: true)
        for job in reading { await job.value }
    }
}
