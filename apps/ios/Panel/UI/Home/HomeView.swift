import SwiftUI

/// Accueil : les notes, les contrôles, le travail à faire et la journée.
struct HomeView: View {
    @Environment(AppContainer.self) private var container
    @Environment(Navigator.self) private var navigator
    @Environment(TaskActions.self) private var actions
    @Environment(Loader<LoadedGrades>.self) private var grades
    @Environment(\.linked) private var linked
    @Environment(\.scenePhase) private var phase
    @State private var today = Loader<TodayView>()
    /// Lus à part : un emploi du temps lent ne retarde pas le reste.
    @State private var slots = Loader<Part<FreeSlots>>()
    @State private var grade: Grade?

    init() {}

    private var isUpdating: Bool { today.isUpdating || slots.isUpdating || grades.isUpdating }

    /// Change quand un devoir ou une tâche est coché : ce qui est fait quitte la liste en douceur.
    private var doneCount: Int { container.planner.state.notebook.values.joined().count(where: \.isDone) }

    var body: some View {
        List {
            school
            NotebookPreview()
            if today.data == nil, let error = today.error {
                ErrorView(error: error) { await today.reload() }
            }
            day
        }
        .animation(.default, value: doneCount)
        .readableWidth()
        .navigationTitle("Accueil")
        .navigationSubtitle(capitalized(fmtDayLong(container.planner.state.today)))
        .toolbar { buttons }
        .showsActivity(isUpdating)
        .refreshable { await refresh() }
        .sheet(item: $grade) { GradeSheet($0) }
        .loads(today) { try await container.api.get("/api/dashboard/today") }
        .loads(slots, key: linked.school.needsReauth) { try await container.api.get("/api/dashboard/today/slots") }
        .onAppear { updateDay() }
        .onChange(of: phase) { _, phase in
            if phase == .active, navigator.tab == .home { updateDay() }
        }
    }

    @ToolbarContentBuilder private var buttons: some ToolbarContent {
        ToolbarItem(placement: .primaryAction) {
            Button("Nouvelle tâche", systemImage: "plus") { actions.open(.create()) }
        }
        ToolbarItem(placement: .topBarTrailing) {
            Button {
                navigator.open(.settingsSection("compte"))
            } label: {
                Avatar(size: 36).frame(minWidth: 44, minHeight: 44).contentShape(.circle)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Compte")
        }
        .sharedBackgroundVisibility(.hidden)
    }

    @ViewBuilder private var school: some View {
        if linked.school.linked {
            SchoolReconnect()
            LastGrades { grade = $0 }
            ComingExams()
        } else {
            SchoolLinkPrompt("vos notes, le cahier de texte et l’emploi du temps")
        }
    }

    @ViewBuilder private var day: some View {
        let view = today.data
        let isExpected = view != nil || today.error == nil
        if linked.gmailAvailable, let mails = view?.mails.data, !mails.toReply.isEmpty {
            MailsToReply(mails: mails, zone: zoneOf(view?.timezone))
        }
        if linked.google.enabled, isExpected { TodayAgenda(view: view) }
        FreeTime(slots: slots)
        if isExpected { PriorityTasks(view: view) }
        if linked.gmailAvailable, isExpected { UnreadMails(view: view) }
    }

    /// De retour sur l'accueil, la journée est relue derrière celle déjà affichée.
    private func updateDay() {
        if today.data != nil, !today.isLoading { Task { await today.reload() } }
    }

    private func refresh() async {
        Task { await slots.reload() }
        Task { await grades.reload() }
        Task {
            await quietly { try await container.planner.loadTasks() }
            await quietly { try await container.planner.loadHomework() }
        }
        // Tâche à part : redessiner la liste pendant la lecture n'interrompt pas celle-ci.
        await Task { await today.reload() }.value
    }
}
