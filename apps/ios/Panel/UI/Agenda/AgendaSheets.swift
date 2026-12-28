import SwiftUI

/// Détail d'un bloc de l'agenda, et ce qu'on peut en faire.
struct BlockSheet: View {
    @Environment(AppContainer.self) private var container
    @Environment(Navigator.self) private var navigator
    @Environment(TaskActions.self) private var actions
    /// Fenêtres ouvertes depuis un devoir du cours : elles se posent sur cette feuille.
    @State private var ownActions = TaskActions()
    @State private var reading = Loader<[HomeworkItem]>()
    let block: AgendaBlock
    /// Ferme la feuille, puis fait la suite.
    let onClose: ((() -> Void)?) -> Void
    let onChanged: () -> Void

    private var isSession: Bool { block.task?.planId != nil }

    private var date: String {
        let day = capitalized(fmtDayLong(block.start.day))
        if block.lastDay > block.start.day { return "\(day) – \(fmtDayLong(block.lastDay))" }
        return block.isAllDay ? day : "\(day), \(block.hours)"
    }

    var body: some View {
        SheetPage(isSession ? "Révision" : block.kind.label) {
            List {
                Section { summary }
                if let course = block.course {
                    CourseDetails(course: course, date: block.start.day, isLoading: reading.isLoading)
                } else {
                    BlockDetails(block: block, onClose: onClose, onOpen: { open($0) }, onChanged: onChanged)
                }
            }
        }
        .taskActions(ownActions)
        .environment(ownActions)
        .presentationDetents([.medium, .large])
        .loads(reading) {
            guard block.course != nil else { return [] }
            return try await container.planner.loadDay(block.start.day)
        }
        // Une ligne ouvre sa propre page : la feuille se referme devant elle.
        .onChange(of: navigator.paths) { onClose(nil) }
    }

    private var summary: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(block.name).font(.title2.bold()).accessibilityAddTraits(.isHeader)
            Text(date).foregroundStyle(.secondary)
            if let course = block.course { CourseTags(course: course) }
        }
        .padding(.vertical, 4)
    }

    private func open(_ action: TaskAction) {
        onClose { actions.open(action) }
    }
}

/// Information d'un bloc : son nom, puis sa valeur en toutes lettres.
private struct Fact: View {
    let label: String
    let value: String
    let icon: String

    var body: some View {
        Label {
            VStack(alignment: .leading, spacing: 2) {
                Text(label).font(.caption).foregroundStyle(.secondary)
                Text(value)
            }
        } icon: {
            Image(systemName: icon).foregroundStyle(.secondary)
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: - Cours

private struct CourseTags: View {
    let course: Course

    /// « COURS » ne dit rien de plus.
    private var type: String? { course.typeCours == "COURS" ? nil : course.typeCours.nonBlank }

    var body: some View {
        if course.isAnnule || course.isModifie || type != nil {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 8) { tags }
                VStack(alignment: .leading, spacing: 6) { tags }
            }
        }
    }

    @ViewBuilder private var tags: some View {
        if course.isAnnule { Tag("Cours annulé", color: .red) }
        if course.isModifie { Tag("Cours modifié", color: .orange) }
        if let type { Tag(subjectTitle(type)) }
    }
}

private struct CourseDetails: View {
    @Environment(AppContainer.self) private var container
    let course: Course
    let date: Day
    let isLoading: Bool

    private var groups: [String] { [course.classe, course.groupe].filter { !$0.isBlank } }

    private var items: [HomeworkItem] {
        (container.planner.state.homework[date] ?? []).filter { item in
            sameCourse(item.subjectCode, item.subject, course.codeMatiere, course.matiere)
        }
    }

    var body: some View {
        let items = self.items
        let homework = items.filter(\.isHomework)
        let lessons = items.filter { !$0.sessionContent.isBlank || !$0.sessionFiles.isEmpty }
        if !course.prof.isBlank || !course.salle.isBlank || !groups.isEmpty { Section { facts } }
        if items.isEmpty, isLoading { Section { SkeletonRows(count: 2) } }
        if !homework.isEmpty {
            Section("À faire pour ce cours") {
                ForEach(homework) { NotebookRow(.homework($0)) }
            }
        }
        if !lessons.isEmpty {
            Section("Contenu de séance") {
                ForEach(lessons) { LessonRow($0) }
            }
        }
    }

    @ViewBuilder private var facts: some View {
        if !course.prof.isBlank { Fact(label: "Professeur", value: course.prof, icon: "person") }
        if !course.salle.isBlank { Fact(label: "Salle", value: course.salle, icon: "mappin.and.ellipse") }
        if !groups.isEmpty {
            Fact(
                label: course.groupe.isBlank ? "Classe" : "Groupe", value: groups.joined(separator: ", "),
                icon: "person.2"
            )
        }
    }
}

// MARK: - Évènement, tâche, trajet ou créneau

private struct BlockDetails: View {
    @Environment(AppContainer.self) private var container
    @Environment(Notifier.self) private var notifier
    @Environment(\.linked) private var linked
    let block: AgendaBlock
    let onClose: ((() -> Void)?) -> Void
    let onOpen: (TaskAction) -> Void
    let onChanged: () -> Void

    /// Séance de révision : son créneau est dans Panel, et parfois aussi dans Google Agenda.
    private var session: PlannerTask? { block.task?.planId == nil ? nil : block.task }

    private var plan: RevisionPlan? {
        guard let id = session?.planId else { return nil }
        return container.planner.state.followed.plans.first { $0.id == id }
    }

    private var change: ExamChange? { plan.flatMap { container.planner.state.followed.changes[$0.id] } }

    private var exam: Exam? {
        plan.map { plan in
            Exam(ref: plan.homeworkRef, date: dateOf(plan.examDate) ?? Day(number: -1_000_000), subject: plan.subject)
        }
    }

    private var eventId: String? { block.event?.id ?? block.task?.calendarEventId }

    private var canMove: Bool {
        if session != nil { return true }
        return linked.google.canPlan && block.kind != .slot && !block.isAllDay && eventId != nil
    }

    /// Tâche planifiée hors d'un plan de révision.
    private var planned: String? {
        guard session == nil, block.kind == .task else { return nil }
        return block.task?.id ?? block.event?.taskId
    }

    private var link: URL? { block.event?.htmlLink.flatMap { URL(string: $0) } }

    var body: some View {
        if hasFacts { Section { facts } }
        if canMove { MoveForm(block: block) { try await move($0, $1) } }
        if hasButtons { Section { buttons } }
    }

    private var hasFacts: Bool {
        if exam != nil || session?.calendarState == "pending" || description != nil { return true }
        return block.event?.location != nil || block.travel?.from != nil || block.travel?.to != nil
    }

    private var hasButtons: Bool { link != nil || exam != nil || session != nil || planned != nil }

    private var description: String? { block.task?.description?.nonBlank }

    @ViewBuilder private var facts: some View {
        if let exam { Fact(label: "Contrôle", value: examText(exam), icon: "doc.text") }
        if let session, session.calendarState == "pending" {
            Fact(
                label: "Google Agenda",
                value: session.calendarEventId == nil ? "Pas encore ajoutée" : "Pas encore à jour",
                icon: "arrow.triangle.2.circlepath"
            )
        }
        if let place = block.event?.location { Fact(label: "Lieu", value: place, icon: "mappin.and.ellipse") }
        if let from = block.travel?.from { Fact(label: "Départ", value: from, icon: "figure.walk") }
        if let to = block.travel?.to { Fact(label: "Arrivée", value: to, icon: "flag") }
        if let description {
            Fact(label: session == nil ? "Description" : "Objectif", value: description, icon: "text.alignleft")
        }
    }

    private func examText(_ exam: Exam) -> String {
        let text = "\(subjectTitle(exam.subject)), \(fmtDayLong(exam.date))"
        return change.map { "\(text). \($0.text())" } ?? text
    }

    private var isExamMoved: Bool {
        if case .moved = change { true } else { false }
    }

    @ViewBuilder private var buttons: some View {
        if let link {
            Link(destination: link) { Label("Ouvrir dans Google Agenda", systemImage: "arrow.up.right.square") }
        }
        if let exam {
            Button(isExamMoved ? "Adapter le plan" : "Modifier le plan", systemImage: "pencil") {
                onOpen(.revise(exam))
            }
        }
        if let session {
            Button("Supprimer", systemImage: "trash", role: .destructive) { onOpen(.delete(session)) }
        }
        if let planned {
            if let task = block.task {
                Button("Voir la tâche", systemImage: "checkmark.circle") { onOpen(.details(task)) }
            }
            Button("Retirer de l’agenda", systemImage: "calendar.badge.minus") { unschedule(planned) }
        }
    }

    private func unschedule(_ task: String) {
        onClose(nil)
        notifier.run {
            try await container.planner.unschedule(task)
            onChanged()
        }
    }

    private func move(_ start: String, _ end: String) async throws {
        if let session {
            let revised = exam
            let minutes = durationMinutes(start, end)
            let moved = try await container.planner.moveSession(session.id, start: start, minutes: minutes)
            if let revised, moved.calendarState == "pending" {
                onOpen(.calendarGaps(revised, nil))
            } else {
                onClose(nil)
            }
        } else if let eventId {
            let body: JSON = ["start": .string(start), "end": .string(end)]
            try await container.api.patch("/api/calendar/events/\(encode(eventId))", body)
            onClose(nil)
            await quietly { try await container.planner.loadTasks() }
        }
        onChanged()
    }
}

/// Déplacement d'un événement Google Agenda ou d'une séance de révision.
private struct MoveForm: View {
    @Environment(AppContainer.self) private var container
    let onMove: (_ start: String, _ end: String) async throws -> Void

    @State private var isOpen = false
    @State private var day: Day
    @State private var from: ClockTime
    @State private var to: ClockTime
    @State private var action = FormAction()

    init(block: AgendaBlock, onMove: @escaping (_ start: String, _ end: String) async throws -> Void) {
        self.onMove = onMove
        _day = State(initialValue: block.start.day)
        _from = State(initialValue: block.start.time)
        _to = State(initialValue: block.end.time)
    }

    private var problem: String? { action.error ?? (to <= from ? "La fin doit suivre le début." : nil) }

    var body: some View {
        if isOpen {
            Section("Déplacer") {
                DayPicker("Jour", day: $day)
                ClockPicker("Début", time: $from)
                ClockPicker("Fin", time: $to)
            }
            Section {
                FormError(problem)
                SubmitButton("Enregistrer le nouveau créneau", isBusy: action.isBusy, action: submit)
                    .disabled(to <= from)
            }
        } else {
            Section {
                Button("Déplacer", systemImage: "clock") {
                    withAnimation { isOpen = true }
                }
            }
        }
    }

    private func submit() {
        let zone = container.planner.state.zone
        let start = isoOf(day, from, zone)
        let end = isoOf(day, to, zone)
        action.run { try await onMove(start, end) }
    }
}

// MARK: - Cours annulés

/// Cours annulés encore dans Google Agenda, à supprimer un par un ou tous à la fois.
struct CancelledCoursesSheet: View {
    @Environment(AppContainer.self) private var container
    @Environment(\.dismiss) private var dismiss
    @State private var action = FormAction()
    let model: AgendaModel
    let mondays: [Day]
    let onChanged: () -> Void

    private var zone: TimeZone { container.planner.state.zone }

    var body: some View {
        let events = model.cancelled(mondays)
        SheetPage("Cours annulés") {
            List {
                Section {
                    ForEach(events) { row($0) }
                } header: {
                    Text(
                        """
                        Ces cours sont annulés mais figurent encore dans Google Agenda. Un événement supprimé reste \
                        30 jours dans la corbeille de Google.
                        """
                    )
                    .font(.subheadline)
                    .textCase(nil)
                }
                if action.error != nil || events.count > 1 {
                    Section {
                        FormError(action.error)
                        if events.count > 1 {
                            SubmitButton("Tout supprimer", isBusy: action.isBusy, role: .destructive) { remove(events) }
                        }
                    }
                }
            }
        }
        .presentationDetents([.medium, .large])
        .onChange(of: events.isEmpty, initial: true) { _, isEmpty in
            if isEmpty { dismiss() }
        }
    }

    private func row(_ event: CalendarEvent) -> some View {
        HStack {
            RowText(event.title, text: "\(fmtDateTime(event.start, zone)) – \(fmtTime(event.end, zone))")
            Button("Supprimer", role: .destructive) { remove([event]) }
                .buttonStyle(.borderless)
                .disabled(action.isBusy)
        }
    }

    private func remove(_ events: [CalendarEvent]) {
        guard let first = mondays.first, let last = mondays.last else { return }
        let body: JSON = [
            "from": .string(first.start(in: zone).iso),
            "to": .string((last + 7).start(in: zone).iso),
            "eventIds": .array(events.prefix(20).map { .string($0.id) }),
        ]
        action.run {
            let path = "/api/calendar/cancelled-courses/remove"
            let result = try await container.api.post(path, body, as: RemovedEvents.self)
            model.forgetCancelled(result.removed)
            onChanged()
        }
    }
}
