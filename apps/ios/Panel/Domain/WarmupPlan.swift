import Foundation

/* Ce qui est préchargé pour le hors-ligne, porté de panel/offline/warmupPlan.ts. */

let warmupInterval = 30 * 60_000
private let maxHomeworkDays = 24

/// Lundis de la semaine précédente, de la courante et des trois suivantes.
func warmupWeeks(_ today: Day) -> [Day] { (-1...3).map { mondayOf(today) + 7 * $0 } }

/// Jours qui ont des devoirs à venir, puis ceux de la semaine en cours.
func warmupHomeworkDays(_ today: Day, _ upcoming: some Collection<Day>) -> [Day] {
    var known: Set<Day> = []
    let days = (upcoming.sorted() + (0...5).map { mondayOf(today) + $0 }).filter { known.insert($0).inserted }
    return Array(days.prefix(maxHomeworkDays))
}

func warmupDue(_ last: Int?, _ now: Int) -> Bool {
    guard let last else { return true }
    return now < last || now - last >= warmupInterval
}
