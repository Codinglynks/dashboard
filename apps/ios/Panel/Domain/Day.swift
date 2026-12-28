import Foundation

/// Jour du calendrier, sans heure ni fuseau (`LocalDate` d'Android).
struct Day: Hashable, Comparable, Sendable {
    /// Jours écoulés depuis le 1er janvier 1970.
    let number: Int

    init(number: Int) {
        self.number = number
    }

    init(_ year: Int, _ month: Int, _ day: Int) {
        // Calcul du calendrier grégorien : l'année commence en mars, le jour ajouté des années bissextiles la termine.
        let shifted = month <= 2 ? year - 1 : year
        let era = floorDiv(shifted, 400)
        let yearOfEra = shifted - era * 400
        let dayOfYear = (153 * (month + (month > 2 ? -3 : 9)) + 2) / 5 + day - 1
        number = era * 146_097 + yearOfEra * 365 + yearOfEra / 4 - yearOfEra / 100 + dayOfYear - 719_468
    }

    /// « AAAA-MM-JJ » ; nil pour toute autre écriture ou un jour qui n'existe pas.
    init?(_ text: some StringProtocol) {
        let parts = text.split(separator: "-", omittingEmptySubsequences: false)
        guard text.utf8.count == 10, parts.count == 3, parts.map(\.utf8.count) == [4, 2, 2],
              let year = digits(parts[0]), let month = digits(parts[1]), let day = digits(parts[2]),
              (1...12).contains(month), (1...31).contains(day)
        else { return nil }
        self.init(year, month, day)
        // 31 avril : le calcul donne le 1er mai.
        if self.day != day { return nil }
    }

    private var civil: (year: Int, month: Int, day: Int) {
        let shifted = number + 719_468
        let era = floorDiv(shifted, 146_097)
        let dayOfEra = shifted - era * 146_097
        let yearOfEra = (dayOfEra - dayOfEra / 1460 + dayOfEra / 36_524 - dayOfEra / 146_096) / 365
        let dayOfYear = dayOfEra - (365 * yearOfEra + yearOfEra / 4 - yearOfEra / 100)
        let index = (5 * dayOfYear + 2) / 153
        let month = index < 10 ? index + 3 : index - 9
        return (yearOfEra + era * 400 + (month <= 2 ? 1 : 0), month, dayOfYear - (153 * index + 2) / 5 + 1)
    }

    var year: Int { civil.year }
    var month: Int { civil.month }
    var day: Int { civil.day }

    /// 1 = lundi, 7 = dimanche.
    var weekday: Int { floorMod(number + 3, 7) + 1 }

    var isWeekend: Bool { weekday > 5 }

    static func < (left: Day, right: Day) -> Bool { left.number < right.number }

    static func + (day: Day, days: Int) -> Day { Day(number: day.number + days) }

    static func - (day: Day, days: Int) -> Day { Day(number: day.number - days) }

    /// Début de ce jour dans un fuseau.
    func start(in zone: TimeZone) -> Date { instant(self, .midnight, zone) }
}

extension Day: CustomStringConvertible {
    /// « AAAA-MM-JJ ».
    var description: String {
        let (year, month, day) = civil
        return "\(padded(year, 4))-\(padded(month))-\(padded(day))"
    }
}

extension Day: Identifiable {
    var id: Int { number }
}

/// Heure d'une horloge, sans jour ni fuseau (`LocalTime` d'Android).
struct ClockTime: Hashable, Comparable, Sendable {
    /// Secondes depuis minuit.
    let seconds: Int

    static let midnight = ClockTime(0, 0)

    init(seconds: Int) {
        self.seconds = seconds
    }

    init(_ hour: Int, _ minute: Int, _ second: Int = 0) {
        seconds = hour * 3600 + minute * 60 + second
    }

    /// « HH:MM » ou « HH:MM:SS ».
    init?(_ text: some StringProtocol) {
        let parts = text.split(separator: ":", omittingEmptySubsequences: false)
        guard (2...3).contains(parts.count), parts.allSatisfy({ $0.utf8.count == 2 }),
              let hour = digits(parts[0]), let minute = digits(parts[1]), hour < 24, minute < 60
        else { return nil }
        let second = parts.count == 3 ? digits(parts[2]) : 0
        guard let second, second < 60 else { return nil }
        self.init(hour, minute, second)
    }

    var hour: Int { seconds / 3600 }
    var minute: Int { seconds / 60 % 60 }
    var second: Int { seconds % 60 }

    /// Minutes depuis minuit.
    var minutes: Int { seconds / 60 }

    static func < (left: ClockTime, right: ClockTime) -> Bool { left.seconds < right.seconds }
}

extension ClockTime: CustomStringConvertible {
    /// « HH:MM ».
    var description: String { "\(padded(hour)):\(padded(minute))" }
}

// MARK: - Aides

func floorDiv(_ value: Int, _ divisor: Int) -> Int {
    let quotient = value / divisor
    return value % divisor != 0 && (value < 0) != (divisor < 0) ? quotient - 1 : quotient
}

func floorMod(_ value: Int, _ divisor: Int) -> Int { value - floorDiv(value, divisor) * divisor }

func padded(_ value: Int, _ length: Int = 2) -> String {
    let text = String(value)
    return String(repeating: "0", count: max(0, length - text.count)) + text
}

/// Nombre écrit avec des chiffres seulement : ni signe, ni espace.
func digits(_ text: some StringProtocol) -> Int? {
    text.utf8.allSatisfy { (48...57).contains($0) } ? Int(text) : nil
}
