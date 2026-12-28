import Testing
@testable import Panel

struct AgendaLayoutTests {
    private func layout(_ spans: (Int, Int)...) -> [Lane] {
        lanes(spans.map { DaySpan(start: $0.0, end: $0.1) })
    }

    @Test func desBlocsQuiSeTouchentGardentTouteLaLargeur() {
        let placed = layout((480, 540), (540, 600))
        #expect(placed == [Lane(index: 0, count: 1), Lane(index: 0, count: 1)])
    }

    @Test func desBlocsQuiSeChevauchentPartagentLaLargeurEtReprennentUneColonneLibre() {
        let placed = layout((480, 600), (480, 540), (540, 600))
        #expect(placed == [Lane(index: 0, count: 2), Lane(index: 1, count: 2), Lane(index: 1, count: 2)])
    }

    @Test func lOrdreDeLaListeNeComptePas() {
        let placed = layout((500, 560), (480, 540), (700, 760))
        #expect(placed == [Lane(index: 1, count: 2), Lane(index: 0, count: 2), Lane(index: 0, count: 1)])
    }

    @Test func uneSemaineCommenceLeLundiLesAutresVuesAujourdHui() {
        let sunday = Day(2026, 12, 27)
        let center = AgendaPeriods.center
        #expect(AgendaPeriods(7, sunday).of(center).first == Day(2026, 12, 21))
        let three = AgendaPeriods(3, sunday)
        #expect(three.of(center).first == sunday)
        #expect(three.pageOf(Day(2026, 12, 26)) == center - 1)
        #expect(three.pageOf(Day(2026, 12, 30)) == center + 1)
    }
}
