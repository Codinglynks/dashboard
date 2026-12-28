import SwiftUI

/// Fenêtre d'une tâche : ce qu'elle contient et ce qu'on peut en faire.
struct TaskDetails: View {
    @Environment(AppContainer.self) private var container
    @Environment(TaskActions.self) private var actions
    @Environment(\.linked) private var linked
    @State private var action = FormAction()
    private let opened: PlannerTask

    init(_ task: PlannerTask) {
        opened = task
    }

    /// La tâche affichée suit ses modifications.
    private var known: PlannerTask? { container.planner.state.tasks?.first { $0.id == opened.id } }

    private var origin: String {
        if opened.planId != nil { return "Séance de révision" }
        switch opened.source {
        case "gmail": return "Tâche créée depuis un mail"
        case "ecoledirecte": return "Devoir"
        default: return "Tâche"
        }
    }

    var body: some View {
        let task = known ?? opened
        let plannedExam = task.planId == nil ? nil : task.exam
        SheetPage(origin) {
            List {
                Section { TaskSummary(task: task) }
                Section {
                    FormError(action.error)
                    SubmitButton(task.isDone ? "Marquer à faire" : "Marquer comme faite", isBusy: action.isBusy) {
                        toggle(task)
                    }
                }
                Section {
                    if let plannedExam {
                        Button("Voir le plan", systemImage: "graduationcap") { actions.open(.revise(plannedExam)) }
                    }
                    if task.planId == nil, !task.isDone, linked.google.canPlan { scheduling(task) }
                    Button("Supprimer", systemImage: "trash", role: .destructive) { actions.open(.delete(task)) }
                        .tint(.red)
                }
            }
            .toolbar {
                if plannedExam == nil {
                    ToolbarItem(placement: .primaryAction) { Button("Modifier") { actions.open(.edit(task)) } }
                }
            }
        }
        .presentationDetents([.medium, .large])
        // Supprimée ailleurs, la fenêtre se ferme.
        .onChange(of: known == nil, initial: true) { _, isMissing in
            if isMissing, actions.current == .details(opened) { actions.close() }
        }
    }

    @ViewBuilder
    private func scheduling(_ task: PlannerTask) -> some View {
        if task.scheduledStart == nil {
            Button("Planifier", systemImage: "calendar.badge.plus") { actions.open(.plan(task)) }
        } else {
            Button("Retirer de l’agenda", systemImage: "calendar.badge.minus") {
                action.run { try await container.planner.unschedule(task.id) }
            }
        }
    }

    private func toggle(_ task: PlannerTask) {
        action.run {
            try await container.planner.setDone(task, !task.isDone)
            actions.close()
        }
    }
}

private struct TaskSummary: View {
    let task: PlannerTask

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(task.title).font(.title2.bold()).accessibilityAddTraits(.isHeader)
            TaskFacts(task)
            if let text = task.description?.nonBlank { Text(text).textSelection(.enabled) }
            if let exam = task.exam {
                let work = task.planId == nil ? "devoir" : "contrôle"
                Hint("Liée au \(work) de \(exam.subject) du \(fmtDayLong(exam.date)).")
            }
        }
        .padding(.vertical, 4)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
