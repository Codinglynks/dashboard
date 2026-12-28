import SwiftUI

/// Un devoir : énoncé, pièces jointes, contenu de la séance, tâches liées et planification.
struct HomeworkView: View {
    @Environment(AppContainer.self) private var container
    @Environment(\.linked) private var linked
    @State private var reading = Loader<[HomeworkItem]>()
    let day: Day
    let id: Int

    init(day: Day, id: Int) {
        self.day = day
        self.id = id
    }

    var body: some View {
        let item = container.planner.state.homework[day]?.first { $0.id == id }
        List {
            if let item {
                HomeworkSections(item: item, reading: reading)
            } else if reading.isLoading {
                SkeletonRows(count: 3)
            } else if let error = reading.error {
                SchoolFailure(error: error) { await reading.reload() }
            } else {
                MessageView(icon: "questionmark.circle", title: "Ce devoir n’est plus dans votre cahier de texte.")
            }
        }
        .readableWidth()
        .navigationTitle(item.map { subjectTitle($0.subject) } ?? "Devoir")
        .navigationSubtitle(item?.teacher.nonBlank ?? "")
        .navigationBarTitleDisplayMode(.inline)
        .showsActivity(reading.isUpdating)
        .loads(reading, key: linked.schoolReady) { try await container.planner.loadDay(day) }
    }
}

private struct HomeworkSections: View {
    @Environment(AppContainer.self) private var container
    @Environment(Notifier.self) private var notifier
    let item: HomeworkItem
    let reading: Loader<[HomeworkItem]>

    private var hasStatement: Bool { !item.content.isBlank || !item.files.isEmpty }
    private var hasLesson: Bool { !item.sessionContent.isBlank || !item.sessionFiles.isEmpty }

    var body: some View {
        Section {
            HomeworkSummaryRow(item: item)
            if item.isHomework { doneButton }
        }
        if hasStatement {
            Section { TextAndFiles(content: item.content, files: item.files, homework: item.id) }
        }
        if !item.isDetailed { statementState }
        if item.isHomework, let ref = item.ref { HomeworkTasks(item: item, ref: ref) }
        if hasLesson {
            Section("Contenu de la séance") {
                TextAndFiles(content: item.sessionContent, files: item.sessionFiles, homework: item.id)
            }
        }
    }

    private var doneButton: some View {
        Button {
            notifier.run { try await container.planner.setDone(item, !item.isDone) }
        } label: {
            Label(
                item.isDone ? "Devoir fait" : "Marquer comme fait",
                systemImage: item.isDone ? "checkmark.circle.fill" : "circle"
            )
            .fontWeight(.semibold)
            .contentTransition(.symbolEffect(.replace))
        }
        .sensoryFeedback(.success, trigger: item.isDone) { _, done in done }
        .accessibilityAddTraits(item.isDone ? .isSelected : [])
    }

    /// Énoncé pas encore lu : la liste des devoirs à venir ne le donne pas.
    @ViewBuilder private var statementState: some View {
        if let error = reading.error {
            SchoolFailure(error: error) { await reading.reload() }
        } else {
            Section { SkeletonRows(count: 2) }
        }
    }
}

private struct HomeworkSummaryRow: View {
    @Environment(AppContainer.self) private var container
    let item: HomeworkItem

    private var deadline: String {
        let day = relativeDay(item.date, container.planner.state.zone)
        return item.isHomework ? "Pour : \(day)" : day
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 12) { deadlineAndExam }
                VStack(alignment: .leading, spacing: 6) { deadlineAndExam }
            }
            if let given = item.givenOn {
                Text("Donné le \(fmtDayLong(given))").font(.subheadline).foregroundStyle(.secondary)
            }
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder private var deadlineAndExam: some View {
        Text(deadline).font(.headline)
        if item.isExam { Tag("Contrôle", color: .orange) }
    }
}

private struct TextAndFiles: View {
    let content: String
    let files: [SchoolDocument]
    let homework: Int

    var body: some View {
        if !content.isBlank { SchoolText(content).padding(.vertical, 4) }
        ForEach(files, id: \.self) { SchoolFileRow(file: $0, homework: homework) }
    }
}

/// Tâches liées au devoir, et ce qu'on peut préparer pour lui.
private struct HomeworkTasks: View {
    @Environment(AppContainer.self) private var container
    @Environment(TaskActions.self) private var actions
    @Environment(\.linked) private var linked
    let item: HomeworkItem
    let ref: String

    private var exam: Exam { Exam(ref: ref, date: item.date, subject: item.subject) }

    var body: some View {
        let planner = container.planner.state
        let tasks = (planner.tasks ?? []).filter { $0.linkedRef == ref }
        if !tasks.isEmpty {
            Section(item.isExam ? "Tâches et révisions" : "Tâches liées") {
                ForEach(tasks) { NotebookRow(.task(entry($0, planner))) }
            }
        }
        Section {
            if canRevise(planner) {
                Button("Réviser", systemImage: "brain.head.profile") { actions.open(.revise(exam)) }
            }
            Button("Ajouter une tâche liée", systemImage: "plus") { actions.open(.create(linkedTo: exam)) }
            if linked.google.canPlan, !item.isDone, item.date >= planner.today {
                Button("Planifier dans l’agenda", systemImage: "calendar.badge.plus") {
                    actions.open(.planHomework(item))
                }
            }
        }
    }

    private func entry(_ task: PlannerTask, _ planner: PlannerState) -> TaskItem {
        TaskItem(task: task, change: task.planId.flatMap { planner.followed.changes[$0] })
    }

    private func canRevise(_ planner: PlannerState) -> Bool {
        guard item.isExam else { return false }
        return item.date > planner.today || revisionOf(ref, planner.followed.plans, planner.tasks ?? []) != nil
    }
}
