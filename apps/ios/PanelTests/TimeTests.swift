import Foundation
import Testing
@testable import Panel

struct TimeTests {
    @Test func leCalendrierSuitCeluiDuSysteme() {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!
        for number in stride(from: -40_000, through: 40_000, by: 17) {
            let day = Day(number: number)
            let parts = calendar.dateComponents([.year, .month, .day, .weekday], from: Date(millis: number * 86_400_000))
            #expect(day.year == parts.year && day.month == parts.month && day.day == parts.day)
            #expect(day.weekday % 7 + 1 == parts.weekday)
            #expect(Day(day.year, day.month, day.day) == day)
            #expect(Day(day.description) == day)
        }
    }

    @Test func refuseUnJourQuiNExistePas() {
        for text in ["2026-02-29", "2026-04-31", "2026-13-01", "2026-1-01", "", "2026-01-01T", "+026-01-01"] {
            #expect(Day(text) == nil, "\(text)")
        }
        #expect(Day("2028-02-29") != nil)
        #expect(dateOf("2026-12-28 08:30") == Day(2026, 12, 28))
    }

    @Test func litEtEcritLesInstants() {
        #expect(instantOf("2027-01-04T07:30:00Z").iso == "2027-01-04T07:30:00Z")
        #expect(instantOf("2027-01-04T07:30:00.250Z").iso == "2027-01-04T07:30:00.250Z")
        #expect(instantOf("2027-01-04T08:30:00+01:00").iso == "2027-01-04T07:30:00Z")
        #expect(instantOf("2027-01-04T08:30:00.5-0230").iso == "2027-01-04T11:00:00.500Z")
        #expect(parseInstant("2027-01-04") == nil)
        #expect(parseInstant("2027-01-04T08:30:00") == nil)
    }

    @Test func lesHeuresSuiventLeFuseau() {
        let zone = defaultZone
        #expect(isoOf(Day(2026, 12, 28), ClockTime(8, 0), zone) == "2026-12-28T07:00:00Z")
        #expect(isoOf(Day(2026, 7, 1), ClockTime(8, 0), zone) == "2026-07-01T06:00:00Z")
        // Passage à l'heure d'été : 2 h 30 n'existe pas ; à l'heure d'hiver, la première des deux.
        #expect(isoOf(Day(2026, 3, 29), ClockTime(2, 30), zone) == "2026-03-29T01:30:00Z")
        #expect(isoOf(Day(2026, 3, 29), ClockTime(3, 0), zone) == "2026-03-29T01:00:00Z")
        #expect(isoOf(Day(2026, 10, 25), ClockTime(2, 30), zone) == "2026-10-25T00:30:00Z")
        #expect(dayOf("2026-12-28T23:30:00Z", zone) == Day(2026, 12, 29))
        #expect(fmtTime("2026-12-28T23:30:00Z", zone) == "00:30")
    }

    @Test func ecritLesDatesEnFrancais() {
        let day = Day(2027, 1, 4)
        #expect(fmtDayShort(day) == "lun. 4 janv.")
        #expect(fmtDayLong(day) == "lundi 4 janvier")
        #expect(fmtDate(day) == "4 janvier 2027")
        #expect(fmtDateTime("2027-01-04T07:30:00Z", defaultZone) == "lun. 4 janv., 08:30")
        #expect(fmtSchoolDateTime("2027-01-04 08:30:12") == "lun. 4 janv., 08:30")
        #expect(fmtSchoolDateTime("bientôt") == "bientôt")
        #expect([45, 60, 95].map(fmtDuration) == ["45 min", "1 h", "1 h 35"])
        #expect(capitalized("été") == "Été")
        #expect(mondayOf(Day(2027, 1, 3)) == Day(2026, 12, 28))
    }

    @Test func lesDatesSontCellesDuSysteme() {
        let formatter = DateFormatter()
        formatter.locale = french
        formatter.timeZone = TimeZone(identifier: "UTC")
        for month in 1...12 {
            let day = Day(2027, month, month + 1)
            let instant = Date(millis: day.number * 86_400_000)
            formatter.dateFormat = "EEE d MMM"
            #expect(fmtDayShort(day) == formatter.string(from: instant))
            formatter.dateFormat = "EEEE d MMMM"
            #expect(fmtDayLong(day) == formatter.string(from: instant))
        }
    }
}
