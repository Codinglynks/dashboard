import Foundation
import Synchronization

/// Heure courante de l'application ; les tests et les captures la fixent.
enum PanelClock {
    private static let fixed = Mutex<Date?>(nil)

    static var source: Date? {
        get { fixed.withLock { $0 } }
        set { fixed.withLock { $0 = newValue } }
    }

    static func now() -> Date { source ?? Date() }

    static func millis() -> Int { now().millis }

    static func today(_ zone: TimeZone) -> Day { now().day(in: zone) }
}

let defaultZone = TimeZone(identifier: "Europe/Paris")!

func zoneOf(_ name: String?) -> TimeZone { name.flatMap(TimeZone.init(identifier:)) ?? defaultZone }

// MARK: - Instants

extension Date {
    init(millis: Int) {
        self.init(timeIntervalSince1970: Double(millis) / 1000)
    }

    /// Millisecondes depuis 1970.
    var millis: Int { Int((timeIntervalSince1970 * 1000).rounded()) }

    private func local(_ zone: TimeZone) -> (day: Int, seconds: Int) {
        let seconds = floorDiv(millis, 1000) + zone.secondsFromGMT(for: self)
        return (floorDiv(seconds, 86_400), floorMod(seconds, 86_400))
    }

    func day(in zone: TimeZone) -> Day { Day(number: local(zone).day) }

    func time(in zone: TimeZone) -> ClockTime { ClockTime(seconds: local(zone).seconds) }

    /// Comme `Instant.toString()` : « 2027-01-04T07:30:00Z », avec les millisecondes s'il y en a.
    var iso: String {
        let day = Day(number: floorDiv(millis, 86_400_000))
        let time = ClockTime(seconds: floorMod(floorDiv(millis, 1000), 86_400))
        let rest = floorMod(millis, 1000)
        return "\(day)T\(time):\(padded(time.second))\(rest == 0 ? "" : ".\(padded(rest, 3))")Z"
    }

    func adding(minutes: Int) -> Date { addingTimeInterval(Double(minutes) * 60) }
}

/// Instant d'un jour et d'une heure locale. Une heure sautée au passage à l'heure d'été est décalée d'autant.
func instant(_ day: Day, _ time: ClockTime, _ zone: TimeZone) -> Date {
    let wall = Double(day.number * 86_400 + time.seconds)
    let before = zone.secondsFromGMT(for: Date(timeIntervalSince1970: wall - 86_400))
    let first = Date(timeIntervalSince1970: wall - Double(before))
    if zone.secondsFromGMT(for: first) == before { return first }
    let after = zone.secondsFromGMT(for: Date(timeIntervalSince1970: wall + 86_400))
    let second = Date(timeIntervalSince1970: wall - Double(after))
    return zone.secondsFromGMT(for: second) == after ? second : first
}

/// « AAAA-MM-JJTHH:MM[:SS[.mmm]] » suivi de « Z » ou d'un décalage.
func parseInstant(_ iso: String) -> Date? {
    guard iso.utf8.count > 16, let day = Day(iso.prefix(10)), iso.dropFirst(10).first == "T" else { return nil }
    let rest = iso.dropFirst(11)
    guard let zoneStart = rest.firstIndex(where: { "Zz+-".contains($0) }) else { return nil }
    let clock = rest[..<zoneStart].split(separator: ".", maxSplits: 1)
    guard let first = clock.first, let time = ClockTime(first) else { return nil }
    var millis = 0
    if clock.count == 2 {
        guard let fraction = digits(clock[1].prefix(3)) else { return nil }
        millis = fraction * [1, 100, 10, 1][min(3, clock[1].count)]
    }
    var offset = 0
    let zone = rest[zoneStart...]
    if zone.first != "Z", zone.first != "z" {
        let parts = zone.dropFirst().filter { $0 != ":" }
        guard parts.count >= 4, let hours = digits(parts.prefix(2)), let minutes = digits(parts.dropFirst(2).prefix(2)) else {
            return nil
        }
        offset = (hours * 60 + minutes) * (zone.first == "-" ? -60 : 60)
    } else if zone.count > 1 {
        return nil
    }
    return Date(millis: (day.number * 86_400 + time.seconds - offset) * 1000 + millis)
}

/// Les dates viennent de l'API, toujours valides : une date illisible devient 1970 plutôt que d'arrêter l'application.
func instantOf(_ iso: String) -> Date { parseInstant(iso) ?? Date(millis: 0) }

func dateOf(_ value: String) -> Day? { Day(value.prefix(10)) }

func dayOf(_ iso: String, _ zone: TimeZone) -> Day { instantOf(iso).day(in: zone) }

func isoOf(_ day: Day, _ time: ClockTime, _ zone: TimeZone) -> String { instant(day, time, zone).iso }

func mondayOf(_ day: Day) -> Day { day - (day.weekday - 1) }

func daysBetween(_ from: Day, _ to: Day) -> Int { to.number - from.number }

func durationMinutes(_ start: String, _ end: String) -> Int {
    Int((Double(instantOf(end).millis - instantOf(start).millis) / 60_000 + 0.5).rounded(.down))
}

// MARK: - Textes, comme apps/web/src/format.ts

private let weekdays = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]
private let shortWeekdays = ["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."]
private let months = [
    "janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre",
]
private let shortMonths = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."]

func fmtTime(_ iso: String, _ zone: TimeZone) -> String { fmtTime(instantOf(iso).time(in: zone)) }

func fmtTime(_ time: ClockTime) -> String { time.description }

/// « lun. 4 janv. »
func fmtDayShort(_ day: Day) -> String { "\(shortWeekdays[day.weekday - 1]) \(day.day) \(shortMonths[day.month - 1])" }

func fmtDayShort(_ iso: String, _ zone: TimeZone) -> String { fmtDayShort(dayOf(iso, zone)) }

/// « lundi 4 janvier »
func fmtDayLong(_ day: Day) -> String { "\(weekdays[day.weekday - 1]) \(day.day) \(months[day.month - 1])" }

/// « 4 janvier 2027 »
func fmtDate(_ day: Day) -> String { "\(day.day) \(months[day.month - 1]) \(day.year)" }

func fmtDate(_ iso: String, _ zone: TimeZone) -> String { fmtDate(dayOf(iso, zone)) }

/// « lun. 4 janv., 08:30 »
func fmtDateTime(_ iso: String, _ zone: TimeZone) -> String { "\(fmtDayShort(iso, zone)), \(fmtTime(iso, zone))" }

/// Date « AAAA-MM-JJ HH:MM:SS » des messages École Directe, à l'heure de l'établissement.
func fmtSchoolDateTime(_ value: String) -> String {
    guard let day = dateOf(value) else { return value }
    let time = value.dropFirst(11).prefix(5)
    return time.count == 5 ? "\(fmtDayShort(day)), \(time)" : fmtDayShort(day)
}

func fmtDuration(_ minutes: Int) -> String {
    if minutes < 60 { return "\(minutes) min" }
    let rest = minutes % 60
    return rest == 0 ? "\(minutes / 60) h" : "\(minutes / 60) h \(padded(rest))"
}

struct Due: Equatable, Sendable {
    let label: String
    let overdue: Bool
    let soon: Bool
}

func relativeDue(_ day: Day, _ zone: TimeZone) -> Due {
    let today = PanelClock.today(zone)
    if day < today { return Due(label: "En retard (\(fmtDayShort(day)))", overdue: true, soon: true) }
    if day == today { return Due(label: "Aujourd’hui", overdue: false, soon: true) }
    return Due(label: day == today + 1 ? "Demain" : fmtDayShort(day), overdue: false, soon: false)
}

func relativeDue(_ iso: String?, _ zone: TimeZone) -> Due? { iso.map { relativeDue(dayOf($0, zone), zone) } }

/// « Aujourd’hui », « Demain » ou le jour.
func relativeDay(_ day: Day, _ zone: TimeZone) -> String {
    switch daysBetween(PanelClock.today(zone), day) {
    case -1: "Hier"
    case 0: "Aujourd’hui"
    case 1: "Demain"
    default: capitalized(fmtDayLong(day))
    }
}

/// Échéance « fin de journée » d'un jour choisi.
func dueOn(_ day: Day, _ zone: TimeZone) -> String { isoOf(day, ClockTime(23, 59), zone) }

// MARK: - Sélecteurs de date d'iOS

/// Le sélecteur travaille avec un instant : midi du jour choisi, dans le fuseau de l'appareil.
func pickerDate(_ day: Day) -> Date { instant(day, ClockTime(12, 0), .current) }

func pickedDay(_ date: Date) -> Day { date.day(in: .current) }

func pickerDate(_ time: ClockTime) -> Date { instant(Day(2001, 1, 1), time, .current) }

func pickedTime(_ date: Date) -> ClockTime {
    let time = date.time(in: .current)
    return ClockTime(time.hour, time.minute)
}
