import SwiftUI

private enum NotebookMode: CaseIterable {
    case upcoming, days

    var label: String {
        switch self {
        case .upcoming: "À venir"
        case .days: "Par jour"
        }
    }
}

/// Cahier de textes : devoirs et tâches mélangés, à venir ou jour par jour avec le contenu des séances.
struct NotebookView: View {
    @Environment(AppContainer.self) private var container
    @Environment(TaskActions.self) private var actions
    @Environment(\.linked) private var linked
    @State private var reading = Loader<Bool>()
    @State private var mode = NotebookMode.upcoming
    /// Jour affiché, compté depuis aujourd'hui.
    @State private var page: Int? = 0

    private var offset: Int { page ?? 0 }

    private var subtitle: String {
        let planner = container.planner.state
        let isWaiting = planner.notebook.isEmpty && reading.isLoading && isMissing(planner, linked)
        return isWaiting ? "Chargement…" : remainingText(planner.notebook, planner.today)
    }

    var body: some View {
        ZStack {
            switch mode {
            case .upcoming: UpcomingList(reading: reading)
            case .days: days
            }
        }
        .safeAreaBar(edge: .top, spacing: 0) { modePicker }
        .navigationTitle("Cahier de texte")
        .navigationSubtitle(subtitle)
        .navigationBarTitleDisplayMode(mode == .upcoming ? .large : .inline)
        .toolbar { buttons }
        .showsActivity(reading.isUpdating)
        .loads(reading, key: linked.schoolReady) {
            let planner = container.planner
            async let tasks: Void = planner.loadTasks()
            async let homework: Void = planner.loadHomework()
            _ = try await (tasks, homework)
            return true
        }
    }

    private var modePicker: some View {
        Picker("Affichage", selection: $mode) {
            ForEach(NotebookMode.allCases, id: \.self) { Text($0.label).tag($0) }
        }
        .pickerStyle(.segmented)
        .labelsHidden()
        .frame(maxWidth: 420)
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
    }

    @ToolbarContentBuilder private var buttons: some ToolbarContent {
        if mode == .days, offset != 0 {
            ToolbarItem(placement: .topBarLeading) {
                Button("Aujourd’hui") { show(0) }
            }
        }
        ToolbarItem(placement: .primaryAction) {
            Button("Nouvelle tâche", systemImage: "plus") {
                actions.open(.create(date: mode == .days ? container.planner.state.today + offset : nil))
            }
        }
    }

    private var days: some View {
        let planner = container.planner.state
        return VStack(spacing: 0) {
            DayStrip(today: planner.today, selected: offset, notebook: planner.notebook) { show($0) }
            Divider()
            DayPager(today: planner.today, page: $page, notebook: reading)
        }
        .background(Color(.systemGroupedBackground), ignoresSafeAreaEdges: .all)
    }

    private func show(_ offset: Int) {
        // Un jour lointain s'affiche d'un coup : les jours traversés ne sont pas lus.
        if abs(offset - self.offset) > 7 {
            page = offset
        } else {
            withAnimation { page = offset }
        }
    }
}

/// Tâches ou devoirs encore jamais lus.
@MainActor
private func isMissing(_ planner: PlannerState, _ linked: Integrations) -> Bool {
    planner.tasks == nil || (linked.schoolReady && !planner.homeworkLoaded)
}

// MARK: - À venir

private struct UpcomingList: View {
    @Environment(AppContainer.self) private var container
    @Environment(\.linked) private var linked
    let reading: Loader<Bool>

    var body: some View {
        let planner = container.planner.state
        let work = UpcomingWork(planner.notebook, planner.today)
        List {
            SchoolReconnect()
            if work.isEmpty { state(planner) }
            if !work.late.isEmpty {
                Section("En retard") {
                    ForEach(work.late) { NotebookRow($0) }
                }
            }
            ForEach(work.coming) { day in
                UpcomingDay(day: day, today: planner.today, zone: planner.zone)
            }
        }
        .animation(.default, value: work.late.map(\.id))
        .readableWidth()
        .refreshable { await reading.reload() }
    }

    @ViewBuilder private func state(_ planner: PlannerState) -> some View {
        if let error = reading.error {
            ErrorView(error: error) { await reading.reload() }
        } else if isMissing(planner, linked) {
            Section { SkeletonRows() }
        } else {
            MessageView(
                icon: "checkmark.circle",
                title: "Rien à faire",
                text: "Vos devoirs et vos tâches à venir s’affichent ici."
            )
        }
    }
}

private struct UpcomingDay: View {
    @Environment(AppContainer.self) private var container
    @Environment(\.linked) private var linked
    let day: NotebookDay
    let today: Day
    let zone: TimeZone

    var body: some View {
        let work = day.items.filter(\.isWork)
        Section {
            ForEach(work) { NotebookRow($0) }
        } header: {
            // Énoncés lus quand le jour arrive à l'écran.
            Text(relativeDay(day.date, zone)).task(id: linked.schoolReady) { readDay() }
        } footer: {
            if let phrase = dayPhrase(work, day.date, today) { Text(phrase) }
        }
    }

    private func readDay() {
        guard day.items.contains(where: { $0.homeworkItem != nil }) else { return }
        // Tâche à part : continuer à faire défiler la liste n'interrompt pas la lecture.
        Task { await quietly { try await container.planner.loadDay(day.date) } }
    }
}

// MARK: - Par jour

/// Pages des jours, qui se balaient. Elles passent sous la barre d'onglets, mais pas sous la bande de jours.
private struct DayPager: View {
    let today: Day
    @Binding var page: Int?
    let notebook: Loader<Bool>

    var body: some View {
        GeometryReader { proxy in
            let safe = proxy.safeAreaInsets
            let insets = EdgeInsets(top: 0, leading: safe.leading, bottom: safe.bottom, trailing: safe.trailing)
            let width = proxy.size.width + safe.leading + safe.trailing
            let height = proxy.size.height + safe.bottom
            ScrollView(.horizontal) {
                LazyHStack(spacing: 0) {
                    ForEach(-notebookRange...notebookRange, id: \.self) { offset in
                        DayPage(date: today + offset, notebook: notebook)
                            .safeAreaPadding(insets)
                            .frame(width: width, height: height)
                    }
                }
                .scrollTargetLayout()
            }
            .scrollTargetBehavior(.paging)
            .scrollPosition(id: $page)
            .scrollIndicators(.hidden)
            .ignoresSafeArea(.container, edges: [.bottom, .horizontal])
        }
    }
}

private struct DayPage: View {
    @Environment(AppContainer.self) private var container
    @Environment(\.linked) private var linked
    @State private var reading = Loader<[HomeworkItem]>()
    let date: Day
    let notebook: Loader<Bool>

    var body: some View {
        let items = container.planner.state.notebook[date] ?? []
        let taught = lessons(in: items)
        List {
            SchoolReconnect()
            Section {
                if items.isEmpty { state } else { ForEach(items.filter(\.isWork)) { NotebookRow($0) } }
            } header: {
                Text(capitalized(fmtDayLong(date)))
            }
            .headerProminence(.increased)
            if !taught.isEmpty {
                Section("Contenu des séances") {
                    ForEach(taught) { LessonRow($0) }
                }
            }
        }
        .readableWidth()
        .refreshable {
            async let all: Void = notebook.reload()
            await quietly { try await container.planner.loadDay(date, force: true) }
            await all
        }
        .loads(reading, key: linked.schoolReady) { try await container.planner.loadDay(date) }
    }

    @ViewBuilder private var state: some View {
        if reading.isLoading {
            SkeletonRows(count: 3)
        } else if let error = reading.error {
            ErrorView(error: error) { await reading.reload() }
        } else {
            MessageView(
                icon: "calendar",
                title: "Rien ce jour-là",
                text: "Ni devoir, ni tâche, ni contenu de séance."
            )
        }
    }

    /// Le contenu de séance d'un cours avec devoir se lit dans le devoir ; il est aussi listé ici.
    private func lessons(in items: [NotebookItem]) -> [HomeworkItem] {
        let homework = items.compactMap(\.homeworkItem)
        return homework.filter { !$0.isHomework } + homework.filter { $0.isHomework && !$0.sessionContent.isBlank }
    }
}
