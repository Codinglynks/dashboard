/// Heures affichées par la grille de l'agenda, en minutes depuis minuit.
struct DaySpan: Equatable, Hashable, Sendable {
    let start: Int
    let end: Int
}

/// Place d'un bloc quand plusieurs se chevauchent : sa colonne, et le nombre de colonnes de son groupe.
struct Lane: Equatable, Hashable, Sendable {
    let index: Int
    let count: Int
}

/// Blocs d'un même jour rangés côte à côte : chaque groupe qui se chevauche se partage la largeur.
func lanes(_ spans: [DaySpan]) -> [Lane] {
    var result = Array(repeating: Lane(index: 0, count: 1), count: spans.count)
    var group: [(block: Int, column: Int)] = []
    var ends: [Int] = []

    func closeGroup() {
        for (block, column) in group { result[block] = Lane(index: column, count: ends.count) }
        group = []
        ends = []
    }

    let order = spans.indices.sorted { (spans[$0].start, -spans[$0].end) < (spans[$1].start, -spans[$1].end) }
    for block in order {
        let span = spans[block]
        if let last = ends.max(), span.start >= last { closeGroup() }
        let column = ends.firstIndex { $0 <= span.start } ?? ends.count
        if column < ends.count {
            ends[column] = span.end
        } else {
            ends.append(span.end)
        }
        group.append((block, column))
    }
    closeGroup()
    return result
}

/// Périodes de `days` jours : la semaine commence le lundi, les autres vues aujourd'hui.
struct AgendaPeriods: Equatable, Sendable {
    static let center = 1000
    static let count = 2 * center + 1

    private let days: Int
    private let origin: Day

    init(_ days: Int, _ today: Day) {
        self.days = days
        origin = days == 7 ? mondayOf(today) : today
    }

    func of(_ page: Int) -> [Day] {
        let first = origin + (page - Self.center) * days
        return (0..<days).map { first + $0 }
    }

    func pageOf(_ date: Day) -> Int { Self.center + floorDiv(daysBetween(origin, date), days) }
}
