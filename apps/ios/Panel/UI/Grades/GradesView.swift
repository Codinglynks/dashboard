import SwiftUI

private enum GradesMode: String, CaseIterable, Identifiable {
    case subjects = "Matières"
    case grades = "Notes"
    case charts = "Graphiques"

    var id: String { rawValue }
}

/// Fenêtre ouverte depuis les notes.
enum GradeWindow: Identifiable {
    case grade(Grade)
    case simulation(Subject)
    case goal(Subject)

    var id: String {
        switch self {
        case .grade(let grade): "note \(grade.id)"
        case .simulation(let subject): "simulation \(subject.key)"
        case .goal(let subject): "objectif \(subject.key)"
        }
    }
}

/// Matières d'un même groupe de l'école (« Enseignements littéraires »…).
private struct SubjectGroup: Identifiable {
    let id: String
    var category: Subject?
    var subjects: [Subject] = []

    static func of(_ subjects: [Subject]) -> [SubjectGroup] {
        var groups: [SubjectGroup] = []
        for subject in subjects {
            if subject.isCategory {
                groups.append(SubjectGroup(id: subject.key, category: subject))
            } else {
                if groups.isEmpty { groups.append(SubjectGroup(id: "")) }
                groups[groups.count - 1].subjects.append(subject)
            }
        }
        return groups
    }

    var title: String? {
        guard let category else { return nil }
        let average = category.average.map { " : \(fmtGrade($0))" } ?? ""
        return subjectTitle(category.name) + average
    }
}

/// Matière et période sous lesquelles un objectif est enregistré.
private struct GoalKey {
    let period: String
    let subject: String

    init?(_ period: Period, _ subject: Subject) {
        guard let start = period.start else { return nil }
        self.period = goalPeriod(start, period.key)
        self.subject = goalSubject(period.subjects, subject.key)
    }

    func matches(_ goal: GradeGoal) -> Bool { goal.period == period && goal.subject == subject }
}

struct GradesView: View {
    @Environment(AppContainer.self) private var container
    @Environment(Loader<LoadedGrades>.self) private var loader
    @Environment(\.linked) private var linked
    @State private var goals = Loader<[GradeGoal]>()
    @State private var simulated: [SimulatedGrade] = []
    @State private var periodKey: String?
    @State private var mode = GradesMode.subjects
    @State private var window: GradeWindow?

    var body: some View {
        let book = loader.data.map { currentGradeBook($0, container.preferences, simulated: simulated) }
        let period = book?.period(periodKey)
        List {
            if linked.school.linked {
                // Sans aucune note, l'erreur propose elle-même la reconnexion.
                if loader.data != nil || loader.error?.isSchoolReauth != true { SchoolReconnect() }
                content(book, period)
            } else {
                SchoolLinkPrompt("vos notes")
            }
        }
        .listSectionSpacing(.compact)
        .navigationTitle("Notes")
        .navigationSubtitle(period?.name ?? "")
        .toolbar {
            if !simulated.isEmpty {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Retirer les notes simulées", systemImage: "arrow.uturn.backward") {
                        withAnimation { simulated = [] }
                    }
                }
            }
        }
        .readableWidth()
        .showsActivity()
        .refreshable {
            await loader.reload()
            await goals.reload()
        }
        .loads(goals, key: linked.school.selectedStudentId) {
            guard let student = linked.school.selectedStudentId else { return [] }
            return try await container.school.goals(student)
        }
        .sheet(item: $window) { window in
            if let period { windowContent(window, period) }
        }
        // Une note simulée ne dure que le temps de la page.
        .onDisappear { simulated = [] }
    }

    @ViewBuilder private func content(_ book: GradeBook?, _ period: Period?) -> some View {
        if let book, let period {
            summary(book, period)
            Section {
                Picker("Affichage", selection: $mode) {
                    ForEach(GradesMode.allCases) { Text($0.rawValue).tag($0) }
                }
                .pickerStyle(.segmented)
                .labelsHidden()
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)
            }
            switch mode {
            case .subjects: subjects(book, period)
            case .grades: allGrades(period)
            case .charts: GradeCharts(book: book, period: period)
            }
        } else if book != nil {
            MessageView(icon: "chart.bar", title: "Aucune note pour le moment")
        } else if let error = loader.error {
            SchoolFailure(error: error) { await loader.reload() }
        } else {
            GradesSkeleton()
        }
    }

    @ViewBuilder private func summary(_ book: GradeBook, _ period: Period) -> some View {
        if let error = loader.data?.staleBecause, !error.isSchoolReauth {
            Section { Notice("Dernières notes synchronisées : \(error.userMessage)") }
        }
        Section {
            if book.periods.count > 1 {
                Picker("Période", selection: Binding { period.key } set: { key in withAnimation { periodKey = key } }) {
                    ForEach(book.periods) { Text($0.name).tag($0.key) }
                }
            }
            GradesSummary(period: period)
        }
    }

    // MARK: - Matières

    @ViewBuilder private func subjects(_ book: GradeBook, _ period: Period) -> some View {
        ForEach(SubjectGroup.of(period.subjects)) { group in
            Section {
                ForEach(group.subjects) { row($0, book, period) }
            } header: {
                if let title = group.title { Text(title) }
            }
        }
        if let appreciation = period.headTeacherAppreciation.nonBlank {
            Section("Appréciation du professeur principal") {
                VStack(alignment: .leading, spacing: 4) {
                    if let teacher = period.headTeacher.nonBlank { Text(teacher).font(.headline) }
                    Text(appreciation)
                }
                .padding(.vertical, 4)
            }
        }
    }

    private func row(_ subject: Subject, _ book: GradeBook, _ period: Period) -> some View {
        let key = GoalKey(period, subject)
        return GradeSubjectRow(
            subject: subject,
            showsRank: book.settings.moyenneRang,
            goal: key.flatMap { key in goals.data?.first(where: key.matches) },
            canAim: goals.data != nil && key != nil && linked.school.selectedStudentId != nil,
            onOpen: { window = $0 },
            onToggle: {
                withAnimation { container.preferences.toggleExcluded(excludedKey(period.key, subject.key)) }
            }
        )
    }

    // MARK: - Notes

    @ViewBuilder private func allGrades(_ period: Period) -> some View {
        let grades = period.grades
        if grades.isEmpty {
            MessageView(icon: "chart.bar", title: "Aucune note pour le moment")
        } else {
            Section {
                ForEach(grades) { grade in
                    Button { window = .grade(grade) } label: { GradeRow(grade: grade) }.foregroundStyle(.primary)
                }
            }
        }
    }

    // MARK: - Fenêtres

    @ViewBuilder private func windowContent(_ window: GradeWindow, _ period: Period) -> some View {
        switch window {
        case .grade(let grade):
            GradeSheet(grade, onForget: grade.isReal ? nil : { forget(grade) })
        case .simulation(let subject):
            SimulationSheet(period: period.key, subject: subject) { grade in
                withAnimation { simulated.append(grade) }
            }
        case .goal(let subject):
            if let key = GoalKey(period, subject) {
                GoalSheet(subject: subject, current: goals.data?.first(where: key.matches)) { target, coef, tests in
                    let goal = GradeGoal(
                        period: key.period, subject: key.subject, target: target, coef: coef, tests: tests
                    )
                    try await save(goal, key)
                } onDelete: {
                    try await delete(key)
                }
            }
        }
    }

    private func forget(_ grade: Grade) {
        withAnimation { simulated.removeAll { $0.id == grade.id } }
    }

    private func save(_ goal: GradeGoal, _ key: GoalKey) async throws {
        guard let student = linked.school.selectedStudentId else { return }
        try await container.school.saveGoal(student, goal)
        goals.data = others(than: key) + [goal]
    }

    private func delete(_ key: GoalKey) async throws {
        guard let student = linked.school.selectedStudentId else { return }
        try await container.school.deleteGoal(student, period: key.period, subject: key.subject)
        goals.data = others(than: key)
    }

    private func others(than key: GoalKey) -> [GradeGoal] { (goals.data ?? []).filter { !key.matches($0) } }
}

/// Moyenne générale et série.
private struct GradesSummary: View {
    @Environment(AppContainer.self) private var container
    let period: Period

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .lastTextBaseline, spacing: 16) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Moyenne générale").font(.subheadline.weight(.semibold)).foregroundStyle(.secondary)
                    Text(fmtAverage(period.generalAverage))
                        .font(.system(.largeTitle, design: .rounded, weight: .bold))
                        .monospacedDigit()
                        .contentTransition(.numericText())
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityElement(children: .combine)
                if let average = period.classGeneralAverage { classAverage(average) }
            }
            streak
        }
        .padding(.vertical, 4)
    }

    private func classAverage(_ average: Double) -> some View {
        VStack(alignment: .trailing, spacing: 0) {
            Text(fmtGrade(average)).font(.title2.weight(.semibold)).monospacedDigit()
            Text("Classe").font(.footnote).foregroundStyle(.secondary)
        }
        .accessibilityElement(children: .combine)
    }

    private var streak: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Image(systemName: period.streak > 0 ? "flame.fill" : "flame")
                .foregroundStyle(period.streak > 0 ? Color.orange : Color.secondary)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text("Série : \(period.streak) (record : \(period.maxStreak))").font(.subheadline.weight(.semibold))
                Text(streakPhrase(period, container.planner.state.today)).font(.footnote).foregroundStyle(.secondary)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

private struct GradesSkeleton: View {
    var body: some View {
        Section {
            VStack(alignment: .leading, spacing: 8) {
                Text("Moyenne générale").font(.subheadline)
                Text("00,00").font(.system(.largeTitle, design: .rounded, weight: .bold))
                Text("Série : 0 (record : 0)").font(.subheadline)
            }
            .padding(.vertical, 4)
            .redacted(reason: .placeholder)
            .accessibilityHidden(true)
        }
        Section { SkeletonRows() }
    }
}
