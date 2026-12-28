import SwiftUI

struct PriorityTag: View {
    let priority: Priority

    init(_ priority: Priority) {
        self.priority = priority
    }

    var body: some View {
        switch priority {
        case .urgent: Tag(priority.label, color: .red)
        case .high: Tag(priority.label, color: .orange)
        case .normal: EmptyView()
        case .low: Tag(priority.label)
        }
    }
}

/// Échéance, durée et créneau d'une tâche.
struct TaskFacts: View {
    private struct Fact: Identifiable {
        let text: String
        var color = Color.secondary

        var id: String { text }
    }

    @Environment(AppContainer.self) private var container
    let task: PlannerTask

    init(_ task: PlannerTask) {
        self.task = task
    }

    private var facts: [Fact] {
        let zone = container.planner.state.zone
        var facts: [Fact] = []
        if task.planId == nil, let due = relativeDue(task.dueAt, zone) {
            facts.append(Fact(text: due.label, color: due.overdue && !task.isDone ? .red : .secondary))
        }
        if let minutes = task.estimatedMinutes { facts.append(Fact(text: fmtDuration(minutes))) }
        if let start = task.scheduledStart {
            let end = task.scheduledEnd.map { " – \(fmtTime($0, zone))" } ?? ""
            facts.append(Fact(text: fmtDateTime(start, zone) + end, color: .accentColor))
        }
        return facts
    }

    var body: some View {
        let shown = facts
        if task.priority != .normal || !shown.isEmpty {
            FlowLayout {
                PriorityTag(task.priority)
                ForEach(shown) { Tag($0.text, color: $0.color) }
            }
        }
    }
}

// MARK: - Lignes

/// Ligne du cahier de textes : devoir ou tâche, avec sa case à cocher.
struct NotebookRow: View {
    let item: NotebookItem

    init(_ item: NotebookItem) {
        self.item = item
    }

    var body: some View {
        switch item {
        case .homework(let homework): HomeworkRow(item: homework)
        case .task(let item): TaskRow(item.task, change: item.change)
        }
    }
}

private struct HomeworkRow: View {
    @Environment(AppContainer.self) private var container
    @Environment(Notifier.self) private var notifier
    @Environment(Navigator.self) private var navigator
    let item: HomeworkItem

    private var text: String? {
        if !item.isHomework { return "Contenu de séance" }
        if !item.content.isBlank { return plainText(item.content) }
        return item.isDone ? "Fait" : nil
    }

    var body: some View {
        let subject = subjectTitle(item.subject)
        let color = subjectColor(item.subject)
        HStack(spacing: 2) {
            if item.isHomework {
                CheckButton(isDone: item.isDone, label: "\(subject) : fait", color: color) { done in
                    notifier.run { try await container.planner.setDone(item, done) }
                }
            }
            ItemButton(title: subject, text: text, isPage: true) {
                navigator.open(.homework(item.date, item.id))
            } mark: {
                if item.isExam { Tag("Contrôle", color: .orange) }
            }
        }
        .listRowInsets(item.isHomework ? checkRowInsets : nil)
    }
}

struct TaskRow: View {
    @Environment(AppContainer.self) private var container
    @Environment(Notifier.self) private var notifier
    @Environment(TaskActions.self) private var actions
    let task: PlannerTask
    let change: ExamChange?

    init(_ task: PlannerTask, change: ExamChange? = nil) {
        self.task = task
        self.change = change
    }

    private var isSession: Bool { task.planId != nil }

    private func slotText(_ zone: TimeZone) -> String? {
        guard let start = task.scheduledStart else { return nil }
        if !isSession { return "planifiée \(fmtDateTime(start, zone))" }
        let end = task.scheduledEnd.map { fmtTime($0, zone) } ?? ""
        return "\(fmtTime(start, zone)) – \(end)"
    }

    private func text(_ due: Due?, _ zone: TimeZone) -> String {
        var parts: [String] = []
        if !isSession, task.linkedSubject != nil { parts.append("Tâche liée") }
        if let slot = slotText(zone) { parts.append(slot) }
        if !isSession {
            if let due { parts.append(due.label) }
            if let minutes = task.estimatedMinutes { parts.append(fmtDuration(minutes)) }
        }
        return parts.joined(separator: " • ")
    }

    var body: some View {
        let zone = container.planner.state.zone
        let due = relativeDue(task.dueAt, zone)
        let isOverdue = due?.overdue == true && !task.isDone && !isSession
        HStack(spacing: 2) {
            CheckButton(isDone: task.isDone, label: "\(task.title) : faite") { done in
                notifier.run { try await container.planner.setDone(task, done) }
            }
            ItemButton(title: task.title, text: text(due, zone), textColor: isOverdue ? .red : nil) {
                actions.open(.details(task))
            } mark: {
                if let change {
                    Tag(change.badge, color: .red)
                } else if !task.isDone {
                    PriorityTag(task.priority)
                }
            }
        }
        .listRowInsets(checkRowInsets)
    }
}

/// Le rond de la case s'aligne sur le texte des autres lignes.
private var checkRowInsets: EdgeInsets { EdgeInsets(top: 4, leading: 8, bottom: 4, trailing: 16) }

/// Contenu d'une ligne, qui ouvre la tâche ou le devoir.
private struct ItemButton<Mark: View>: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    let title: String
    let text: String?
    var textColor: Color?
    /// Ouvre une page plutôt qu'une feuille.
    var isPage = false
    let action: () -> Void
    @ViewBuilder let mark: () -> Mark

    var body: some View {
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 6))
            : AnyLayout(HStackLayout(spacing: 8))
        Button {
            action()
        } label: {
            HStack(spacing: 8) {
                layout {
                    RowText(title, text: text, textColor: textColor)
                    mark()
                }
                if isPage {
                    Image(systemName: "chevron.right")
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(.tertiary)
                        .accessibilityHidden(true)
                }
            }
            .frame(minHeight: 44)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
    }
}
