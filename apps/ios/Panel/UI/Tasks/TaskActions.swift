import SwiftUI

enum TaskAction: Hashable, Sendable {
    case details(PlannerTask)
    case create(date: Day? = nil, linkedTo: Exam? = nil, title: String = "", text: String = "")
    case edit(PlannerTask)
    case delete(PlannerTask)
    case plan(PlannerTask)
    case planHomework(HomeworkItem)
    case revise(Exam, alreadyPlanned: Bool = false)
    case deletePlan(RevisionPlan)
    /// Ce que Google Agenda n'a pas reçu, après un échec.
    case calendarGaps(Exam, String?)
}

/// Fenêtre ouverte sur une tâche, la même depuis l'accueil, le cahier de textes ou l'agenda.
@MainActor
@Observable
final class TaskActions {
    /// Actions ouvertes l'une depuis l'autre : une confirmation se pose sur la feuille d'où elle vient.
    private var opened: [TaskAction] = []

    var current: TaskAction? { opened.last }

    func open(_ action: TaskAction) {
        if current != action { opened.append(action) }
    }

    func close() {
        opened = []
    }

    /// Feuille à afficher, sous la confirmation s'il y en a une.
    fileprivate func page(_ planner: PlannerRepository) -> TaskAction? {
        opened.last(where: { TaskPrompt($0, planner) == nil })
    }

    /// Referme la confirmation ; la feuille du dessous reste ouverte.
    fileprivate func closePrompt(_ planner: PlannerRepository) {
        while let last = opened.last, TaskPrompt(last, planner) != nil { opened.removeLast() }
    }
}

extension PlannerTask {
    var exam: Exam? {
        guard let linkedRef, let date = linkedDate.flatMap(dateOf) else { return nil }
        return Exam(ref: linkedRef, date: date, subject: linkedSubject ?? "")
    }
}

extension RevisionPlan {
    fileprivate var exam: Exam {
        Exam(ref: homeworkRef, date: dateOf(examDate) ?? Day(number: -1_000_000), subject: subject)
    }
}

extension View {
    /// Présente la fenêtre de l'action en cours ; à poser une fois, à la racine des pages.
    func taskActions(_ actions: TaskActions) -> some View { modifier(TaskActionHost(actions: actions)) }
}

private struct TaskActionHost: ViewModifier {
    @Environment(AppContainer.self) private var container
    let actions: TaskActions

    func body(content: Content) -> some View {
        let page = actions.page(container.planner)
        content
            .modifier(TaskPrompts(actions: actions, isOnSheet: false))
            .sheet(isPresented: Binding { page != nil } set: { if !$0 { actions.close() } }) {
                TaskSheet(actions: actions, page: page)
            }
    }
}

/// Une seule feuille : son contenu change avec l'action, sans la refermer.
private struct TaskSheet: View {
    let actions: TaskActions
    let page: TaskAction?
    /// Gardée pendant que la feuille se referme.
    @State private var shown: TaskAction?

    init(actions: TaskActions, page: TaskAction?) {
        self.actions = actions
        self.page = page
        _shown = State(initialValue: page)
    }

    var body: some View {
        ZStack {
            if let shown { TaskPage(action: shown).id(shown) }
        }
        .modifier(TaskPrompts(actions: actions, isOnSheet: true))
        .onChange(of: page) { _, next in
            if let next { withAnimation(.snappy) { shown = next } }
        }
    }
}

private struct TaskPage: View {
    @Environment(AppContainer.self) private var container
    let action: TaskAction

    private var zone: TimeZone { container.planner.state.zone }

    var body: some View {
        switch action {
        case .details(let task):
            TaskDetails(task)
        case .create(let date, let exam, let title, let text):
            TaskEditor(date: date, linkedTo: exam, title: title, text: text)
        case .edit(let task):
            TaskEditor(task, zone)
        case .plan(let task):
            PlanView(task)
        case .planHomework(let homework):
            HomeworkPlan(homework: homework)
        case .revise(let exam, let alreadyPlanned):
            RevisionView(exam, alreadyPlanned: alreadyPlanned)
        case .calendarGaps(let exam, let error):
            CalendarGapsView(exam: exam, error: error)
        case .delete, .deletePlan:
            EmptyView()
        }
    }
}

/// Un devoir se planifie par la tâche que Panel en dérive.
private struct HomeworkPlan: View {
    @Environment(AppContainer.self) private var container
    @Environment(Notifier.self) private var notifier
    @Environment(TaskActions.self) private var actions
    let homework: HomeworkItem

    private var isOpen: Bool { actions.current == .planHomework(homework) }

    var body: some View {
        SheetPage("Planifier", subtitle: homework.subject) { LoadingView() }
            .task {
                do {
                    let task = try await container.planner.derivedTask(homework)
                    if isOpen { actions.open(.plan(task)) }
                } catch is CancellationError {
                    // Fermée en cours de route : rien à dire.
                } catch {
                    notifier.show(error.userMessage, icon: "exclamationmark.circle.fill")
                    if isOpen { actions.close() }
                }
            }
    }
}

private struct CalendarGapsView: View {
    @Environment(TaskActions.self) private var actions
    let exam: Exam
    let error: String?

    var body: some View {
        SheetPage("Google Agenda") {
            List { CalendarNotice(exam, error: error, onDone: { actions.close() }) }
        }
        .presentationDetents([.medium, .large])
    }
}

// MARK: - Confirmations

/// Question posée par une alerte.
private enum TaskPrompt: Equatable {
    case deleteTask(PlannerTask)
    case deletePlan(RevisionPlan)
    case examCancelled(RevisionPlan)

    /// Nil si l'action s'affiche dans la feuille.
    @MainActor
    init?(_ action: TaskAction, _ planner: PlannerRepository) {
        switch action {
        case .delete(let task):
            self = .deleteTask(task)
        case .deletePlan(let plan):
            self = .deletePlan(plan)
        case .revise(let exam, _):
            let state = planner.state
            guard let plan = revisionOf(exam.ref, state.followed.plans, state.tasks ?? [])?.plan,
                  state.followed.changes[plan.id] == .cancelled
            else { return nil }
            self = .examCancelled(plan)
        default:
            return nil
        }
    }

    var title: String {
        switch self {
        case .deleteTask(let task): task.planId == nil ? "Supprimer la tâche" : "Supprimer la séance"
        case .deletePlan: "Supprimer le plan"
        case .examCancelled: "Adapter le plan"
        }
    }

    @MainActor
    func text(_ state: PlannerState) -> String {
        switch self {
        case .deleteTask(let task):
            guard task.planId != nil else {
                return "« \(task.title) » sera supprimée définitivement. " +
                    "Un créneau déjà planifié reste dans votre agenda Google."
            }
            let start = task.scheduledStart.map { fmtDateTime($0, state.zone) } ?? ""
            let event = task.calendarState == nil ? "" : ", ainsi que son événement Google Agenda"
            return "La séance du \(start) sera supprimée\(event). Les autres séances du plan sont gardées."
        case .deletePlan(let plan):
            let isInCalendar = (state.tasks ?? []).contains { $0.planId == plan.id && $0.calendarState != nil }
            let events = isInCalendar ? " Leurs événements Google Agenda aussi ; les autres ne changent pas." : ""
            return "Toutes les séances de révision du contrôle de \(plan.subject) seront supprimées, " +
                "même celles déjà faites.\(events)"
        case .examCancelled(let plan):
            let change = ExamChange.cancelled.text(dateOf(plan.examDate))
            return "\(change) Vous pouvez garder les séances de révision ou supprimer tout le plan."
        }
    }
}

/// Alerte de l'action en cours, posée sur la feuille si elle est ouverte, sinon sur la page.
private struct TaskPrompts: ViewModifier {
    @Environment(AppContainer.self) private var container
    @Environment(Notifier.self) private var notifier
    let actions: TaskActions
    let isOnSheet: Bool

    private var planner: PlannerRepository { container.planner }

    private var prompt: TaskPrompt? {
        guard let action = actions.current, (actions.page(planner) != nil) == isOnSheet else { return nil }
        return TaskPrompt(action, planner)
    }

    func body(content: Content) -> some View {
        let shown = prompt
        content.alert(
            shown?.title ?? "",
            isPresented: Binding { shown != nil } set: { if !$0 { actions.closePrompt(planner) } },
            presenting: shown
        ) { prompt in
            buttons(prompt)
        } message: { prompt in
            Text(prompt.text(planner.state))
        }
    }

    @ViewBuilder
    private func buttons(_ prompt: TaskPrompt) -> some View {
        switch prompt {
        case .deleteTask(let task):
            Button("Supprimer", role: .destructive) { delete(task) }
        case .deletePlan(let plan):
            Button("Supprimer", role: .destructive) { delete(plan) }
        case .examCancelled(let plan):
            Button("Garder") { keep(plan) }
            Button("Supprimer le plan", role: .destructive) { confirmDeletion(plan) }
        }
        Button("Annuler", role: .cancel) {}
    }

    private func delete(_ task: PlannerTask) {
        notifier.run {
            let page = actions.page(planner)
            let result = try await planner.deleteTask(task)
            finish(page, task.planId == nil ? nil : task.exam, result.calendarError)
        }
    }

    private func delete(_ plan: RevisionPlan) {
        notifier.run {
            let page = actions.page(planner)
            let result = try await planner.deleteRevision(plan)
            finish(page, plan.exam, result.calendarError)
        }
    }

    /// Après un changement de séances : ferme la feuille, ou dit ce que Google Agenda n'a pas reçu.
    private func finish(_ page: TaskAction?, _ exam: Exam?, _ error: String?) {
        if let exam, let error {
            actions.open(.calendarGaps(exam, error))
        } else if actions.page(planner) == page {
            actions.close()
        }
    }

    private func keep(_ plan: RevisionPlan) {
        notifier.run { try await planner.keepRevision(plan, .cancelled) }
    }

    private func confirmDeletion(_ plan: RevisionPlan) {
        Task {
            // Une alerte n'en ouvre une autre qu'une fois refermée.
            try? await Task.sleep(for: .milliseconds(500))
            actions.open(.deletePlan(plan))
        }
    }
}
