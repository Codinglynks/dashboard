import SwiftUI

private let priorities: [Priority] = [.low, .normal, .high, .urgent]

/// Création ou modification d'une tâche.
struct TaskEditor: View {
    @Environment(AppContainer.self) private var container
    @Environment(TaskActions.self) private var actions
    @State private var action = FormAction()
    @State private var title: String
    @State private var text: String
    @State private var minutes: String
    @State private var priority: Priority
    @State private var due: Day?
    @FocusState private var isTitleFocused: Bool
    private let task: PlannerTask?
    /// Devoir auquel lier la nouvelle tâche.
    private let exam: Exam?

    init(date: Day?, linkedTo exam: Exam?, title: String, text: String) {
        task = nil
        self.exam = exam
        _title = State(initialValue: title)
        _text = State(initialValue: text)
        _minutes = State(initialValue: "")
        _priority = State(initialValue: .normal)
        _due = State(initialValue: exam?.date ?? date)
    }

    init(_ task: PlannerTask, _ zone: TimeZone) {
        self.task = task
        exam = nil
        _title = State(initialValue: task.title)
        _text = State(initialValue: task.description ?? "")
        _minutes = State(initialValue: task.estimatedMinutes.map { "\($0)" } ?? "")
        _priority = State(initialValue: task.priority)
        _due = State(initialValue: task.dueAt.map { dayOf($0, zone) })
    }

    private var length: Int? { Int(minutes) }

    private var isLengthValid: Bool { minutes.isEmpty || length.map { (5...1440).contains($0) } == true }

    private var linkText: String? {
        guard let linked = exam ?? task?.exam else { return nil }
        return "Liée au devoir de \(linked.subject) du \(fmtDayLong(linked.date)) : elle s’affiche avec lui " +
            "dans le cahier de texte."
    }

    var body: some View {
        SheetPage(task == nil ? "Nouvelle tâche" : "Modifier la tâche") {
            Form {
                texts
                details
                if let linkText { Section { Hint(linkText) } }
                Section {
                    FormError(action.error)
                    SubmitButton(task == nil ? "Créer" : "Enregistrer", isBusy: action.isBusy) { save() }
                        .disabled(title.isBlank || !isLengthValid)
                }
            }
        }
        .onAppear { isTitleFocused = task == nil && title.isEmpty }
    }

    private var texts: some View {
        Section {
            TextField("Titre", text: $title).focused($isTitleFocused).keepsAtMost(200, $title)
            TextField("Description", text: $text, axis: .vertical).lineLimit(2...12).keepsAtMost(5000, $text)
        } footer: {
            if title.isEmpty { Text("Ex. : réviser le chapitre 4") }
        }
    }

    private var details: some View {
        Section {
            LabeledContent("Durée") {
                HStack(spacing: 4) {
                    TextField("Durée", text: $minutes, prompt: Text(""))
                        .keyboardType(.numberPad)
                        .multilineTextAlignment(.trailing)
                        .foregroundStyle(.primary)
                        .onChange(of: minutes) { _, value in
                            let kept = String(value.filter { $0.isASCII && $0.isNumber }.prefix(4))
                            if kept != value { minutes = kept }
                        }
                    Text("min")
                }
            }
            Picker("Priorité", selection: $priority) {
                ForEach(priorities, id: \.self) { Text($0.label).tag($0) }
            }
            DayField("Échéance", day: $due, suggestion: container.planner.state.today)
        } footer: {
            if !isLengthValid { Text("Entre 5 et 1440 minutes.").foregroundStyle(.red) }
        }
    }

    private func save() {
        action.run {
            let draft = TaskDraft(
                title: title,
                description: text,
                estimatedMinutes: length,
                priority: priority,
                dueAt: dueAt(container.planner.state.zone),
                linkedTo: exam
            )
            if let task {
                try await container.planner.updateTask(task.id, draft)
            } else {
                try await container.planner.createTask(draft)
            }
            actions.close()
        }
    }

    private func dueAt(_ zone: TimeZone) -> String? {
        // Échéance inchangée : son heure exacte est gardée.
        if let known = task?.dueAt, due == dayOf(known, zone) { return known }
        return due.map { dueOn($0, zone) }
    }
}

extension View {
    /// Texte limité à `count` caractères : la suite n'est pas acceptée par l'API.
    func keepsAtMost(_ count: Int, _ text: Binding<String>) -> some View {
        onChange(of: text.wrappedValue) { _, value in
            if value.count > count { text.wrappedValue = String(value.prefix(count)) }
        }
    }
}
