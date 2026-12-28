import SwiftUI

/// Application connectée : comptes reliés, puis onglets et pages.
struct SignedInView: View {
    private struct Warmup: Hashable {
        let isReady: Bool
        let student: Int?
        let isActive: Bool
    }

    private struct SchoolKey: Hashable {
        let source: School
        let student: Int?
    }

    @Environment(AppContainer.self) private var container
    @Environment(\.user) private var user
    @Environment(\.scenePhase) private var phase

    var body: some View {
        Group {
            if let linked = container.integrations.state {
                Group {
                    if user.onboarding.isPending {
                        OnboardingView()
                    } else {
                        // Autre élève ou autre école : toutes les pages repartent de zéro.
                        StudentView(linked).id(SchoolKey(source: linked.source, student: linked.school.selectedStudentId))
                    }
                }
                .environment(\.linked, linked)
                // Préchargement pour le hors-ligne, tant que l'application est à l'écran.
                .task(id: Warmup(
                    isReady: linked.schoolReady, student: linked.school.selectedStudentId, isActive: phase == .active
                )) {
                    if phase == .active { try? await container.warmUp(user.id) }
                }
            } else {
                LoadingView()
            }
        }
        .task {
            try? await container.integrations.load(user.id)
            await container.push.sync(user.id)
        }
    }
}

/// Pages d'un élève : barre d'onglets, ou barre latérale sur iPad.
private struct StudentView: View {
    @Environment(AppContainer.self) private var container
    @Environment(\.linked) private var linked
    @Environment(\.scenePhase) private var phase
    @State private var navigator: Navigator?
    @State private var grades = Loader<LoadedGrades>()
    @State private var actions = TaskActions()
    private let start: Integrations

    init(_ linked: Integrations) {
        start = linked
    }

    var body: some View {
        Group {
            if let navigator {
                StartupHost {
                    Tabs(navigator: navigator)
                        .taskActions(actions)
                        .sheet(item: Bindable(navigator).draft) { DraftSheet(draft: $0) }
                }
                .environment(navigator)
                .environment(actions)
                .environment(grades)
                .previewsFiles()
                .onChange(of: PageRequest.shared.url, initial: true) { _, url in open(url, navigator) }
            }
        }
        .onAppear(perform: prepare)
        .task(id: linked.schoolReady) { await load() }
        .loads(grades, key: linked.schoolReady) {
            guard linked.school.linked else { return LoadedGrades(raw: RawGrades(), staleBecause: nil) }
            return try await container.school.grades()
        }
        .onChange(of: phase) { _, phase in
            if phase == .active { Task { await refreshTasks() } }
        }
    }

    /// Page d'accueil choisie au démarrage : la changer dans les réglages vaut pour la prochaine ouverture.
    private func prepare() {
        guard navigator == nil else { return }
        // Avant le premier affichage : aucun devoir de l'élève précédent n'est entrevu.
        container.planner.forgetHomework()
        navigator = Navigator(homeDestination(container.session.user?.homePage ?? "", start))
    }

    private func load() async {
        let planner = container.planner
        async let zone: Void = quietly { try await planner.loadZone() }
        async let tasks: Void = refreshTasks()
        if linked.schoolReady { await quietly { try await planner.loadHomework() } }
        _ = await (zone, tasks)
    }

    private func refreshTasks() async {
        await quietly { try await container.planner.loadTasks() }
        await container.planner.syncRevisions()
    }

    private func open(_ url: String?, _ navigator: Navigator) {
        guard let url else { return }
        PageRequest.shared.url = nil
        if let destination = destination(url, linked) { navigator.open(destination) }
    }
}

private struct Tabs: View {
    @Environment(\.linked) private var linked
    @Bindable var navigator: Navigator

    var body: some View {
        TabView(selection: $navigator.tab) {
            ForEach(linked.tabs) { tab in
                Tab(tab.label, systemImage: tab.icon, value: tab) {
                    NavigationStack(path: navigator.path(tab)) {
                        RootPage(tab: tab).navigationDestination(for: Route.self) { RoutePage(route: $0) }
                    }
                }
            }
        }
        .tabViewStyle(.sidebarAdaptable)
        .tabBarMinimizeBehavior(.onScrollDown)
        .showsOffline()
    }
}

private struct RootPage: View {
    let tab: AppTab

    var body: some View {
        switch tab {
        case .home: HomeView()
        case .notebook: NotebookView()
        case .agenda: AgendaView()
        case .grades: GradesView()
        case .mail: GmailView()
        case .more: MoreView()
        }
    }
}

private struct RoutePage: View {
    let route: Route

    var body: some View {
        switch route {
        case .homework(let day, let id): HomeworkView(day: day, id: id)
        case .messages: SchoolMessagesView()
        case .message(let id, let folder, let sent): SchoolMessageView(id: id, folder: folder, sent: sent)
        case .gmail: GmailView()
        case .mailThread(let id, let label): MailThreadView(id: id, label: label)
        case .schoolLife: SchoolLifeView()
        case .documents: DocumentsView()
        case .settings: SettingsView()
        case .settingsSection(let section): SettingsSectionView(section: section)
        case .patchNotes: PatchNotesView()
        }
    }
}

private struct DraftSheet: View {
    let draft: Draft

    var body: some View {
        switch draft {
        case .message(let subject, let recipient, let isReply):
            SchoolComposeView(subject: subject, recipient: recipient, isReply: isReply)
        case .mail(let to, let subject, let replyTo):
            MailComposeView(to: to, subject: subject, replyTo: replyTo)
        }
    }
}
