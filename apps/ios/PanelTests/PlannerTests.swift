import Foundation
import Testing
@testable import Panel

/// Les dépôts, avec les réponses enregistrées de l'API.
@MainActor
struct PlannerTests {
    private let panel: FakePanel
    private let container: AppContainer
    private var planner: PlannerRepository { container.planner }

    init() async throws {
        panel = try .recorded()
        container = .test(panel)
        try await container.session.refresh()
        try await container.integrations.load("u-admin")
        try await planner.loadTasks()
        try await planner.loadHomework()
    }

    private func firstHomework() throws -> HomeworkItem {
        let items = planner.state.homework.sorted { $0.key < $1.key }.flatMap(\.value)
        return try #require(items.first { $0.isHomework && !$0.isDone })
    }

    private func isDone(_ item: HomeworkItem) -> Bool? {
        planner.state.homework[item.date]?.first { $0.id == item.id }?.isDone
    }

    @Test func ouvreLeCompteEtSesEcoles() async {
        #expect(container.session.user?.displayName == "Alex Martin")
        #expect(container.integrations.value.source == .ecoleDirecte)
        #expect(container.integrations.value.student?.name == "Camille Martin")
        #expect(container.integrations.value.schoolReady)
        #expect(!planner.state.notebook.isEmpty)
        #expect(await panel.missing.isEmpty)
    }

    @Test func unDevoirCocheHorsLigneEstEnvoyeAuRetourDeLaConnexion() async throws {
        let item = try firstHomework()
        await panel.setOffline(true)
        try await planner.setDone(item, true)
        #expect(isDone(item) == true)
        #expect(container.outbox.pending.homework(of: .ecoleDirecte) == [item.id: true])
        #expect(container.connectivity.state.offline)
        await panel.setOffline(false)
        await planner.flush()
        #expect(container.outbox.pending.count == 0)
        #expect(!container.connectivity.state.offline)
    }

    @Test func unRefusAnnuleLaCoche() async throws {
        let refusing = StubTransport()
        await refusing.answer(200, #"{"csrfToken":"a"}"#)
        await refusing.answer(422, "{}")
        let other = AppContainer.test(refusing)
        other.planner.apply(PlannerTask(id: "t", title: "Tâche"))
        let task = try #require(other.planner.state.tasks?.first)
        await #expect(throws: ApiError.self) { try await other.planner.setDone(task, true) }
        #expect(other.planner.state.tasks == [task])
    }

    @Test func leDetailDUnJourGardeSonEnonce() async throws {
        let item = try firstHomework()
        try await planner.loadDay(item.date)
        #expect(planner.state.homework[item.date]?.allSatisfy(\.isDetailed) == true)
        try await planner.loadHomework()
        #expect(planner.state.homework[item.date]?.contains { !$0.content.isEmpty } == true)
    }

    @Test func laDeconnexionEffaceToutMemeHorsLigne() async throws {
        #expect(await container.api.saved("/api/tasks") != nil)
        await panel.setOffline(true)
        try await container.session.logout()
        #expect(container.session.state == .signedOut)
        #expect(await container.api.saved("/api/tasks") == nil)
        #expect(container.preferences.lastUser == nil)
    }

    @Test func uneEcoleExpireeProposeDeSeReconnecter() async throws {
        let refusing = StubTransport()
        await refusing.answer(409, #"{"error":{"code":"reauth_required","message":"Reconnectez-vous"}}"#)
        let other = AppContainer.test(refusing)
        await #expect(throws: ApiError.self) { try await other.school.schoolLife() }
        // Statuts pas encore lus : rien à corriger.
        #expect(other.integrations.state == nil)
    }
}
