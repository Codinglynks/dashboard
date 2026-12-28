import Foundation

/* Heure de début dans un créneau libre (« Planifier »), portée de panel/tasks/plan-time.ts. */

private let minLead = 5 * 60_000

struct StartBounds: Equatable, Sendable {
    let min: ClockTime
    let max: ClockTime
}

private func timeOf(_ millis: Int, _ zone: TimeZone) -> ClockTime { Date(millis: millis).time(in: zone) }

/// Bornes de l'heure de début possible : début du créneau (pas dans le passé) → fin − durée.
func startBounds(_ slot: Slot, _ zone: TimeZone, minutes: Int, now: Int) -> StartBounds? {
    let earliest = max(instantOf(slot.start).millis, now + minLead)
    let latest = instantOf(slot.end).millis - minutes * 60_000
    if latest < earliest { return nil }
    let rounded = (earliest + 59_999) / 60_000 * 60_000
    return StartBounds(min: timeOf(rounded, zone), max: timeOf(latest / 60_000 * 60_000, zone))
}

enum StartTime: Equatable, Sendable {
    case at(Date)
    case refused(String)
}

func startInSlot(_ slot: Slot, _ zone: TimeZone, _ wanted: ClockTime, minutes: Int, now: Int) -> StartTime {
    guard let bounds = startBounds(slot, zone, minutes: minutes, now: now) else {
        return .refused("Ce créneau est trop court pour la durée choisie.")
    }
    let start = instant(dayOf(slot.start, zone), wanted, zone)
    if start < instantOf(slot.start) || start.adding(minutes: minutes) > instantOf(slot.end) {
        return .refused("Choisissez une heure de début entre \(fmtTime(bounds.min)) et \(fmtTime(bounds.max)).")
    }
    if start.millis < now + minLead { return .refused("Cette heure est déjà passée.") }
    return .at(start)
}
