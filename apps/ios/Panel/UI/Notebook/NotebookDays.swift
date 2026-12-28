import Foundation

/// Un jour du cahier de textes et ce qu'il contient.
struct NotebookDay: Equatable, Identifiable, Sendable {
    let date: Day
    let items: [NotebookItem]

    var id: Int { date.number }
}

extension NotebookItem {
    /// Tâche ou devoir, et non un contenu de séance seul.
    var isWork: Bool {
        switch self {
        case .homework(let item): item.isHomework
        case .task: true
        }
    }

    var isToDo: Bool { isWork && !isDone }

    var homeworkItem: HomeworkItem? {
        switch self {
        case .homework(let item): item
        case .task: nil
        }
    }
}

/// Ce que montre « À venir » : les tâches en retard, puis chaque jour à partir d'aujourd'hui.
struct UpcomingWork: Equatable, Sendable {
    let late: [NotebookItem]
    let coming: [NotebookDay]

    init(_ notebook: Notebook, _ today: Day) {
        let days = notebook.sorted { $0.key < $1.key }
        late = days.filter { $0.key < today }.flatMap(\.value).filter { $0.homeworkItem == nil && !$0.isDone }
        coming = days
            .filter { $0.key >= today && $0.value.contains(where: \.isWork) }
            .map { NotebookDay(date: $0.key, items: $0.value) }
    }

    var isEmpty: Bool { late.isEmpty && coming.isEmpty }
}

func remainingText(_ notebook: Notebook, _ today: Day) -> String {
    let count = notebook.reduce(0) { total, day in
        day.key < today ? total : total + day.value.count(where: \.isToDo)
    }
    switch count {
    case 0: return "Rien à faire pour le moment"
    case 1: return "1 élément à faire"
    default: return "\(count) éléments à faire"
    }
}

/// « lun. »
func weekdayLabel(_ day: Day) -> String { String(fmtDayShort(day).prefix { $0 != " " }) }
