import SwiftUI

private let maxObjective = 300
private let maxStatement = 2000
private let googleErrors: Set<String> = ["google_error", "google_reauth_required", "google_quota"]

private func sessionsLabel(_ count: Int, _ minutes: Int) -> String {
    "\(count) séance\(count > 1 ? "s" : "") de \(minutes) minutes"
}

private func daysLabel(_ days: Int) -> String {
    switch days {
    case ..<0: "passé"
    case 0: "aujourd’hui"
    case 1: "demain"
    default: "dans \(days) jours"
    }
}

/// Plan de révision d'un contrôle : séances proposées dans les créneaux libres.
struct RevisionView: View {
    @Environment(AppContainer.self) private var container
    @Environment(TaskActions.self) private var actions
    @State private var shown: RevisionContext?
    private let exam: Exam
    private let alreadyPlanned: Bool

    init(_ exam: Exam, alreadyPlanned: Bool) {
        self.exam = exam
        self.alreadyPlanned = alreadyPlanned
    }

    var body: some View {
        let latest = RevisionContext(exam, container.planner.state)
        let context = shown ?? latest
        // Plan créé ailleurs entre-temps, ou contrôle déplacé : la fenêtre repart de ses séances.
        RevisionPage(context: context, alreadyPlanned: alreadyPlanned)
            .id(context.key)
            .onChange(of: latest, initial: true) { _, latest in
                // Plan enregistré ou supprimé : la feuille se referme telle quelle.
                if actions.current == .revise(exam, alreadyPlanned: alreadyPlanned) { shown = latest }
            }
    }
}

private struct RevisionPage: View {
    @Environment(AppContainer.self) private var container
    @Environment(TaskActions.self) private var actions
    @State private var availability = Loader<RevisionAvailability>()
    @State private var draft: RevisionDraft?
    @State private var keeping = FormAction()
    @State private var google = true
    let context: RevisionContext
    let alreadyPlanned: Bool

    private var dateText: String {
        let days = daysBetween(container.planner.state.today, context.exam.date)
        return "\(capitalized(fmtDayLong(context.exam.date))) (\(daysLabel(days)))"
    }

    var body: some View {
        SheetPage("Réviser", subtitle: context.exam.subject) {
            Form {
                Section { Label(dateText, systemImage: "calendar") }
                notices
                sessions
                if let plan = context.revision?.plan {
                    Section {
                        Button("Supprimer le plan", systemImage: "trash", role: .destructive) {
                            actions.open(.deletePlan(plan))
                        }
                        .tint(.red)
                    }
                }
            }
            .showsActivity(availability.isUpdating)
        }
        .loads(availability, key: google) {
            try await container.planner.availability(
                context.exam.date, planId: context.revision?.plan.id, google: google
            )
        }
        .onChange(of: availability.data, initial: true) { _, data in
            guard draft == nil, let data else { return }
            draft = RevisionDraft(context, data, today: container.planner.state.today)
        }
    }

    @ViewBuilder private var notices: some View {
        if alreadyPlanned {
            Section { Notice("Ce contrôle a déjà un plan de révision : le voici.", tone: .info) }
        }
        if let plan = context.revision?.plan {
            if let change = context.change {
                Section {
                    Notice(changeText(plan, change), action: keeping.isBusy ? nil : "Garder le plan tel quel") {
                        keep(plan, change)
                    }
                    FormError(keeping.error)
                }
            } else {
                CalendarNotice(context.exam)
            }
        }
    }

    @ViewBuilder private var sessions: some View {
        if let data = availability.data, let draft {
            RevisionForm(context: context, google: google, data: data, availability: availability, draft: draft)
        } else if let error = availability.error {
            ErrorView(error: error) { await availability.reload() }
            if google, googleErrors.contains(error.code) {
                Section { Button("Continuer sans Google Agenda") { google = false } }
            }
        } else {
            SkeletonRows()
        }
    }

    private func changeText(_ plan: RevisionPlan, _ change: ExamChange) -> String {
        "\(change.text(dateOf(plan.examDate))) Vos séances à faire sont replacées avant cette date ; rien ne " +
            "change avant validation."
    }

    private func keep(_ plan: RevisionPlan, _ change: ExamChange) {
        keeping.run {
            try await container.planner.keepRevision(plan, change)
            actions.close()
        }
    }
}

private struct RevisionForm: View {
    @Environment(AppContainer.self) private var container
    @Environment(TaskActions.self) private var actions
    @Environment(Navigator.self) private var navigator
    let context: RevisionContext
    let google: Bool
    let data: RevisionAvailability
    let availability: Loader<RevisionAvailability>
    let draft: RevisionDraft

    private var exam: Exam { context.exam }
    private var today: Day { container.planner.state.today }
    private var isOver: Bool { daysBetween(today, exam.date) < 1 }

    var body: some View {
        let problems = draft.problems(data, planDate: context.revision.flatMap { dateOf($0.plan.examDate) })
        if !isOver { settings }
        if let issue = data.coursesIssue { Section { CoursesNotice(issue) } }
        if let shortage = draft.shortage {
            ShortageNotice(shortage: shortage) { shorter in
                draft.settle(count: shorter.count, minutes: shorter.minutes, data)
            } onFreeTime: {
                actions.close()
                navigator.open(.settingsSection("temps-libre"))
            }
        }
        ForEach(Array(draft.rows.enumerated()), id: \.element.key) { index, row in
            SessionSection(
                row: row,
                number: index + 1,
                examDate: exam.date,
                zone: zoneOf(data.timezone),
                today: today,
                isEditable: !isOver && !row.isDone,
                problem: isOver ? nil : problems[row.key],
                draft: draft
            )
        }
        if data.aiLinked, !isOver, !draft.toDo.isEmpty { objectives }
        if !isOver { validation(isReady: problems.isEmpty) }
    }

    private var settings: some View {
        Section {
            NumberStepper(
                label: "Séances",
                value: Binding { draft.count } set: { draft.settle(count: $0, minutes: draft.minutes, data) },
                range: min(max(1, draft.doneCount), revisionMaxSessions)...revisionMaxSessions
            )
            NumberStepper(
                label: "Durée",
                value: Binding { draft.minutes } set: { draft.settle(count: draft.count, minutes: $0, data) },
                range: revisionMinMinutes...revisionMaxMinutes,
                step: 5
            ) { "\($0) min" }
        }
    }

    private var objectives: some View {
        Section {
            Button(
                draft.search.isBusy ? "Recherche d’objectifs…" : "Proposer des objectifs", systemImage: "sparkles"
            ) { suggest() }
                .disabled(draft.search.isBusy || draft.saving.isBusy)
            FormError(draft.search.error)
        } footer: {
            Text("L’énoncé du contrôle est transmis à votre IA.")
        }
    }

    private func validation(isReady: Bool) -> some View {
        Section {
            FormError(draft.saving.error)
            SubmitButton("Valider", isBusy: draft.saving.isBusy) { save() }
                .disabled(draft.rows.isEmpty || !isReady || draft.search.isBusy)
        } footer: {
            if context.revision == nil, !draft.rows.isEmpty {
                Text("Rien n’est ajouté à votre agenda avant validation.")
            }
        }
    }

    private func suggest() {
        let sessions = draft.toDo
        draft.search.run {
            let day = try await container.planner.loadDay(exam.date)
            let content = day.first { $0.ref == exam.ref }?.content ?? ""
            let statement = String(plainText(content).prefix(maxStatement))
            let found = try await container.planner.objectives(exam, statement: statement, sessions: sessions)
            withAnimation { draft.apply(found, to: sessions) }
        }
    }

    private func save() {
        draft.saving.run {
            do {
                let result = try await container.planner.saveRevision(
                    context.revision?.plan, exam, draft.rows, google: google
                )
                finish(result)
            } catch let error as ApiError {
                // L'agenda a changé entre-temps : l'erreur s'affiche aussi sous la séance concernée.
                if error.code == "slot_busy" { Task { await availability.reload() } }
                throw error
            }
        }
    }

    private func finish(_ result: RevisionResult) {
        if context.revision == nil, !result.created {
            actions.open(.revise(exam, alreadyPlanned: true))
        } else if let error = result.calendarError {
            actions.open(.calendarGaps(exam, error))
        } else {
            actions.close()
        }
    }
}

/// Pas assez de place avant le contrôle : des séances plus courtes, ou les règles de temps libre à revoir.
private struct ShortageNotice: View {
    let shortage: Shortage
    let onSettle: (Alternative) -> Void
    let onFreeTime: () -> Void

    private var text: String {
        let shorter = shortage.alternative.map { " \(sessionsLabel($0.count, $0.minutes)) tiendraient mieux." } ?? ""
        if shortage.placed > 0 {
            return "Il n’y a de la place que pour \(sessionsLabel(shortage.placed, shortage.minutes)).\(shorter)"
        }
        return "Aucun créneau libre de \(shortage.minutes) minutes avant le contrôle.\(shorter)"
    }

    var body: some View {
        if let shorter = shortage.alternative {
            Section { Notice(text, action: "Proposer") { onSettle(shorter) } }
        } else if shortage.placed > 0 {
            Section { Notice(text) }
        } else {
            MessageView(
                icon: "calendar.badge.exclamationmark",
                title: "Aucun créneau libre avant le contrôle.",
                action: "Temps libre",
                onAction: onFreeTime
            )
        }
    }
}

private struct SessionSection: View {
    let row: SessionRow
    let number: Int
    let examDate: Day
    let zone: TimeZone
    let today: Day
    let isEditable: Bool
    let problem: String?
    let draft: RevisionDraft

    private var title: String {
        let before = daysBetween(row.date, examDate)
        return before > 0 ? "Séance \(number) • J-\(before)" : "Séance \(number)"
    }

    /// Du jour même à la veille du contrôle ; une séance hors de ces dates reste affichée à la sienne.
    private var days: ClosedRange<Day> { min(today, row.date)...max(examDate - 1, row.date) }

    var body: some View {
        let slot = row.slot(zone)
        Section {
            if isEditable {
                DayPicker("Jour", day: Binding { row.date } set: { draft.move(row.key, to: $0) }, in: days)
                ClockPicker(
                    "Début (fin à \(fmtTime(slot.end, zone)))",
                    time: Binding { row.time } set: { draft.move(row.key, at: $0) }
                )
            } else {
                Text(summary(slot))
            }
            FormError(problem)
            if let objective = row.objective {
                if isEditable {
                    ObjectiveField(text: Binding { objective } set: { draft.setObjective(row.key, $0) })
                } else {
                    Text(objective).font(.subheadline).foregroundStyle(.secondary)
                }
            }
        } header: {
            SectionHeader(title, action: isEditable ? "Retirer" : nil) {
                withAnimation { draft.remove(row.key) }
            }
        }
    }

    private func summary(_ slot: Slot) -> String {
        let time = "\(capitalized(fmtDayLong(row.date))), \(fmtTime(slot.start, zone)) – \(fmtTime(slot.end, zone))"
        return row.isDone ? "Faite : \(time)" : time
    }
}

private struct ObjectiveField: View {
    @Binding var text: String

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text("Objectif").font(.caption).foregroundStyle(.secondary).accessibilityHidden(true)
            TextField("Objectif", text: $text, axis: .vertical).keepsAtMost(maxObjective, $text)
        }
    }
}
