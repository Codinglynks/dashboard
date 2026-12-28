import Foundation

/* Répartition des séances de révision, portée de packages/shared/src/revision-planner.ts (que l'API utilise aussi). */

let revisionWindowDays = 14
let revisionDefaultMinutes = 45
let revisionMinMinutes = 15
let revisionMaxMinutes = 180
let revisionMaxSessions = 6

private let minute = 60_000
private let afterCourses = 30 * minute
private let betweenSessions = 15 * minute

/// Une séance proposée ne commence pas avant ce délai : le temps de lire et de valider.
private let lead = 15 * minute
private let freeDayStart = ClockTime(10, 0)
private let shorterMinutes = [120, 90, 60, 45, 30, 20, 15]

/// Plage en millisecondes depuis 1970.
private struct Interval {
    let start: Int
    let end: Int

    init(start: Int, end: Int) {
        self.start = start
        self.end = end
    }

    init(_ slot: Slot) {
        self.init(start: millis(slot.start), end: millis(slot.end))
    }
}

private func millis(_ iso: String) -> Int { instantOf(iso).millis }

func defaultSessionCount(_ daysLeft: Int) -> Int { min(max(daysLeft, 0), 3) }

/// Jours visés avant le contrôle : J-7, J-3 et J-1, resserrés s'il est proche, complétés jusqu'à J-14.
func revisionTargets(_ daysLeft: Int, _ count: Int) -> [Int] {
    if daysLeft < 1 || count < 1 { return [] }
    let first = min(daysLeft, revisionWindowDays)
    let base: [Int]
    if daysLeft >= 7 {
        base = [7, 3, 1]
    } else if daysLeft >= 4 {
        base = [daysLeft, (daysLeft + 1) / 2, 1]
    } else {
        base = [3, 2, 1].filter { $0 <= daysLeft }
    }
    var days = Array(base.suffix(count))
    while days.count < min(count, first) {
        var length = first - days[0]
        var day = first
        for index in 1..<days.count {
            let gap = days[index - 1] - days[index]
            // À égalité, l'intervalle le plus proche du contrôle.
            if gap >= max(2, length) {
                length = gap
                day = (days[index - 1] + days[index]) / 2
            }
        }
        days.append(day)
        days.sort(by: >)
    }
    let single = days.count
    var index = 0
    while days.count < count {
        days.append(days[index % single])
        index += 1
    }
    return days.sorted(by: >)
}

private func roundUp(_ value: Int, _ step: Int) -> Int { (value + step - 1) / step * step }

private func firstFit(_ free: [Interval], from: Int, length: Int) -> Int? {
    for slot in free {
        for step in [15 * minute, 5 * minute, minute] {
            let start = roundUp(max(slot.start, from), step)
            if start + length <= slot.end { return start }
        }
    }
    return nil
}

private func without(_ free: [Interval], _ placed: [Interval]) -> [Interval] {
    var slots = free
    for session in placed {
        let start = session.start - betweenSessions
        let end = session.end + betweenSessions
        slots = slots.flatMap { slot -> [Interval] in
            if end <= slot.start || start >= slot.end { return [slot] }
            let around = [Interval(start: slot.start, end: start), Interval(start: end, end: slot.end)]
            return around.filter { $0.end > $0.start }
        }
    }
    return slots
}

private struct FreeDay {
    let free: [Interval]
    let preferred: [Int]
}

private func groupByDay(_ availability: RevisionAvailability) -> [Day: FreeDay] {
    let zone = zoneOf(availability.timezone)
    var lastCourse: [Day: Int] = [:]
    for course in availability.busy where course.kind == "course" {
        let day = dayOf(course.start, zone)
        let end = millis(course.end)
        lastCourse[day] = max(lastCourse[day] ?? end, end)
    }
    var days: [Day: FreeDay] = [:]
    for (day, slots) in Dictionary(grouping: availability.slots, by: { dayOf($0.start, zone) }) {
        let preferred: [Int]
        if let end = lastCourse[day] {
            preferred = [end + afterCourses, end]
        } else {
            preferred = [instant(day, freeDayStart, zone).millis]
        }
        days[day] = FreeDay(free: slots.map { Interval($0) }, preferred: preferred)
    }
    return days
}

struct RevisionProposal: Equatable, Sendable {
    /// Séances ajoutées à celles déjà choisies.
    let sessions: [Slot]
    let wanted: Int
    /// Séances plus courtes qui tiendraient mieux, quand la place manque.
    let alternative: Alternative?
}

struct Alternative: Equatable, Sendable {
    let count: Int
    let minutes: Int
}

private func place(
    _ examDate: Day,
    _ availability: RevisionAvailability,
    now: Int,
    kept: [Slot],
    days: [Day: FreeDay],
    count: Int,
    minutes: Int
) -> [Slot] {
    let zone = zoneOf(availability.timezone)
    let daysLeft = daysBetween(Date(millis: now).day(in: zone), examDate)
    let length = minutes * minute
    var placed: [Int: [Interval]] = [:]
    var added: [Interval] = []
    var targets = revisionTargets(daysLeft, count)
    for slot in kept {
        let before = daysBetween(dayOf(slot.start, zone), examDate)
        placed[before, default: []].append(Interval(slot))
        let nearest = targets.indices.min { abs(targets[$0] - before) < abs(targets[$1] - before) }
        if let nearest { targets.remove(at: nearest) }
    }

    func tryDay(_ before: Int) -> Bool {
        guard let day = days[examDate - before] else { return false }
        let already = placed[before] ?? []
        let free = without(day.free, already)
        for from in day.preferred + [0] {
            guard let start = firstFit(free, from: max(from, now + lead), length: length) else { continue }
            let session = Interval(start: start, end: start + length)
            placed[before] = already + [session]
            added.append(session)
            return true
        }
        return false
    }

    func sessionsOn(_ day: Int) -> Int { placed[day]?.count ?? 0 }

    // Les jours visés d'abord, puis pour ceux sans place le jour libre le plus proche, d'abord plus tôt.
    var displaced: [Int] = []
    for target in targets where sessionsOn(target) > 0 || !tryDay(target) {
        displaced.append(target)
    }
    for target in displaced {
        func rank(_ day: Int) -> (Int, Int, Int) { (sessionsOn(day), abs(day - target), -day) }
        let others = (1...min(daysLeft, revisionWindowDays)).sorted { rank($0) < rank($1) }
        for day in others where tryDay(day) { break }
    }
    return added.sorted { $0.start < $1.start }.map {
        Slot(start: Date(millis: $0.start).iso, end: Date(millis: $0.end).iso)
    }
}

/// Séances proposées avant le contrôle, jamais le jour même ni en dehors des créneaux libres.
func proposeRevision(
    _ examDate: Day,
    _ availability: RevisionAvailability,
    now: Int,
    count: Int? = nil,
    minutes: Int = revisionDefaultMinutes,
    kept: [Slot] = []
) -> RevisionProposal {
    let today = Date(millis: now).day(in: zoneOf(availability.timezone))
    let daysLeft = daysBetween(today, examDate)
    let wanted = daysLeft < 1 ? 0 : count ?? defaultSessionCount(daysLeft)
    let days = groupByDay(availability)

    func sessions(lasting length: Int) -> [Slot] {
        place(examDate, availability, now: now, kept: kept, days: days, count: wanted, minutes: length)
    }

    let proposed = sessions(lasting: minutes)
    var alternative: Alternative?
    var best = kept.count + proposed.count
    if best < wanted {
        for shorter in shorterMinutes where shorter < minutes && best != wanted {
            let placed = kept.count + sessions(lasting: shorter).count
            if placed > best {
                best = placed
                alternative = Alternative(count: placed, minutes: shorter)
            }
        }
    }
    return RevisionProposal(sessions: proposed, wanted: wanted, alternative: alternative)
}

/// Motif de refus d'une séance, ou nil si elle convient.
func revisionSessionProblem(
    _ session: Slot,
    _ examDate: Day,
    _ zone: TimeZone,
    busy: [BusyTime],
    others: [Slot],
    now: Int
) -> String? {
    let start = millis(session.start)
    let end = millis(session.end)
    if start < now { return "Cette heure est déjà passée." }
    let day = dayOf(session.start, zone)
    if day >= examDate { return "Choisissez un jour avant le contrôle." }
    if Date(millis: end - 1).day(in: zone) != day { return "La séance doit finir avant minuit." }
    if others.contains(where: { millis($0.start) < end && millis($0.end) > start }) {
        return "Une autre séance du plan est à cette heure."
    }
    guard let taken = busy.first(where: { millis($0.start) < end && millis($0.end) > start }) else { return nil }
    return taken.kind == "course"
        ? "Vous avez cours à cette heure : \(taken.label)."
        : "Déjà pris dans votre agenda : \(taken.label)."
}
