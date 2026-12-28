import SwiftUI

/// Dernières notes, qui défilent à l'horizontale.
struct LastGrades: View {
    @Environment(AppContainer.self) private var container
    @Environment(Navigator.self) private var navigator
    @Environment(Loader<LoadedGrades>.self) private var grades
    @Environment(\.linked) private var linked
    let onOpen: (Grade) -> Void

    var body: some View {
        // Session expirée : la reconnexion est déjà proposée en haut de la page.
        if grades.data != nil || !linked.school.needsReauth || grades.error?.isSchoolReauth != true {
            HomeSection("Dernières notes", onOpen: { navigator.select(.grades) }) { content }
        }
    }

    @ViewBuilder private var content: some View {
        if let data = grades.data {
            let last = currentGradeBook(data, container.preferences).lastGrades
            if last.isEmpty {
                EmptyRow("Aucune note pour le moment.", icon: "chart.bar")
            } else {
                GradeStrip {
                    ForEach(last) { grade in
                        Button {
                            onOpen(grade)
                        } label: {
                            GradeCard(grade)
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
        } else if let error = grades.error {
            ErrorView(error: error) { await grades.reload() }
        } else {
            GradeStrip {
                ForEach(0..<4, id: \.self) { _ in GradeCard(placeholder) }
            }
            .redacted(reason: .placeholder)
            .disabled(true)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Chargement")
        }
    }

    private var placeholder: Grade {
        Grade(
            id: "", name: "mmmmmmmmmmm", subjectKey: "", subjectName: "mmmmmmmm", value: 10,
            date: container.planner.state.today
        )
    }
}

private struct GradeStrip<Cards: View>: View {
    @ViewBuilder let cards: () -> Cards

    var body: some View {
        ScrollView(.horizontal) {
            HStack(alignment: .top, spacing: 10) { cards() }.scrollTargetLayout()
        }
        .scrollTargetBehavior(.viewAligned)
        .scrollIndicators(.hidden)
        .scrollClipDisabled()
        .listRowInsets(EdgeInsets())
        .listRowBackground(Color.clear)
    }
}

struct ComingExams: View {
    @Environment(AppContainer.self) private var container
    @Environment(\.linked) private var linked

    var body: some View {
        let planner = container.planner.state
        let exams = coming(planner)
        if !exams.isEmpty || planner.homeworkLoaded {
            HomeSection("Prochains contrôles") {
                if exams.isEmpty { EmptyRow("Aucun contrôle prévu.") }
                ForEach(exams, id: \.self) { exam in
                    NavigationLink(value: Route.homework(exam.date, exam.id)) { row(exam, planner.today) }
                }
            }
        } else if linked.schoolReady {
            HomeSection("Prochains contrôles") { SkeletonRows(count: 2) }
        }
    }

    private func coming(_ planner: PlannerState) -> [HomeworkItem] {
        let days = planner.homework.filter { $0.key >= planner.today }.sorted { $0.key < $1.key }
        return Array(days.flatMap(\.value).filter(\.isExam).prefix(4))
    }

    private func row(_ exam: HomeworkItem, _ today: Day) -> some View {
        let days = daysBetween(today, exam.date)
        return HomeRow(
            icon: "doc.text",
            color: subjectColor(exam.subject),
            title: subjectTitle(exam.subject),
            text: capitalized(fmtDayLong(exam.date)),
            detail: days == 0 ? "Aujourd’hui" : "J-\(days)"
        )
    }
}

/// Les deux prochains jours où il reste quelque chose à faire.
struct NotebookPreview: View {
    @Environment(AppContainer.self) private var container
    @Environment(Navigator.self) private var navigator
    @Environment(\.linked) private var linked

    var body: some View {
        let planner = container.planner.state
        let days = remaining(planner)
        HomeSection("Cahier de texte", onOpen: { navigator.select(.notebook) }) {
            if !days.isEmpty {
                ForEach(days) { day in
                    Text(relativeDay(day.date, planner.zone))
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.secondary)
                        .accessibilityAddTraits(.isHeader)
                        .listRowSeparator(.hidden, edges: .bottom)
                    ForEach(day.items) { NotebookRow($0) }
                }
            } else if planner.tasks != nil, planner.homeworkLoaded || !linked.schoolReady {
                EmptyRow("Rien à faire pour le moment.")
            } else {
                SkeletonRows(count: 4)
            }
        }
    }

    private func remaining(_ planner: PlannerState) -> [NotebookDay] {
        let coming = planner.notebook.filter { $0.key >= planner.today }.sorted { $0.key < $1.key }
        let days = coming.map { NotebookDay(date: $0.key, items: Array($0.value.filter(\.isToDo).prefix(5))) }
        return Array(days.filter { !$0.items.isEmpty }.prefix(2))
    }
}
