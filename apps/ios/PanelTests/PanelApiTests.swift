import Foundation
import Testing
@testable import Panel

@MainActor
struct PanelApiTests {
    private let server = StubTransport()
    private let container: AppContainer
    private var api: PanelApi { container.api }

    init() {
        container = .test(server)
    }

    private func error(_ code: String) -> String { #"{"error":{"code":"\#(code)","message":"Refusé"}}"# }

    @Test func jetonCsrfPerimeUnSeulNouvelEssai() async throws {
        api.setCsrf("ancien")
        await server.answer(403, error("csrf"))
        await server.answer(200, #"{"csrfToken":"neuf"}"#)
        await server.answer(200, #"{"ok":true}"#)
        try await api.post("/api/tasks")
        let requests = await server.requests
        #expect(requests.map { $0.value(forHTTPHeaderField: "X-CSRF-Token") } == ["ancien", nil, "neuf"])
        #expect(requests.map { $0.url?.path() } == ["/api/tasks", "/api/auth/csrf", "/api/tasks"])
        #expect(requests.allSatisfy { $0.value(forHTTPHeaderField: "X-Panel-Privacy-Consent") == "1" })
    }

    @Test func motDePasseRedemandePuisRequeteRenvoyee() async throws {
        api.setCsrf("a")
        var asked = 0
        api.onPasswordRequired = {
            asked += 1
            return true
        }
        await server.answer(403, error("password_confirmation_required"))
        await server.answer(200, #"{"ok":true}"#)
        try await api.post("/api/account/totp/disable")
        #expect(asked == 1)
        #expect(await server.requests.count == 2)
    }

    @Test func serveurEnPanneLaCopieEnregistreeEstServie() async throws {
        await server.answer(200, #"{"tasks":[{"id":"a","title":"Tâche"}]}"#)
        #expect(try await !api.read("/api/tasks", as: TasksResponse.self).saved)
        await server.answer(500, "")
        let again = try await api.read("/api/tasks", as: TasksResponse.self)
        #expect(again.saved)
        #expect(again.value.tasks.map(\.id) == ["a"])
        #expect(!container.connectivity.state.offline)
        // Sans réponse du tout, l'état hors ligne est signalé.
        await server.close()
        #expect(try await api.read("/api/tasks", as: TasksResponse.self).saved)
        #expect(container.connectivity.state.offline)
        #expect(container.connectivity.state.savedAt != nil)
        let refused = await #expect(throws: ApiError.self) { try await api.get("/api/account", as: AccountInfo.self) }
        #expect(refused?.isOffline == true)
    }

    @Test func unRefusNEstPasRemplaceParLaCopie() async throws {
        await server.answer(200, #"{"tasks":[]}"#)
        _ = try await api.get("/api/tasks", as: TasksResponse.self)
        await server.answer(404, error("not_found"))
        let refused = await #expect(throws: ApiError.self) { try await api.get("/api/tasks", as: TasksResponse.self) }
        #expect(refused?.code == "not_found")
        #expect(refused?.message == "Refusé")
    }

    @Test func reponseIllisible() async throws {
        await server.answer(200, "<html>")
        let refused = await #expect(throws: ApiError.self) { try await api.get("/api/tasks", as: TasksResponse.self) }
        #expect(refused?.userMessage == "Réponse inattendue du serveur")
        #expect(ApiError(status: 502, body: Data()).code == "http_502")
        let issues = #"{"error":{"code":"validation","message":"Non","issues":[{"message":"Titre vide"},{"message":"Date"}]}}"#
        #expect(ApiError(status: 400, body: Data(issues.utf8)).userMessage == "Titre vide · Date")
    }

    @Test func lesCookiesDeSessionSuiventLesRequetesEtDisparaissentALaDeconnexion() async throws {
        await server.answer(200, "{}", ["Set-Cookie": "session=abc; Path=/; HttpOnly; Max-Age=600, csrf=d%3D; Path=/; Max-Age=60"])
        try await api.warm("/api/a")
        await server.answer(200, "{}")
        try await api.warm("/api/b")
        #expect(await server.requests.map { $0.value(forHTTPHeaderField: "Cookie") } == [nil, "csrf=d%3D; session=abc"])
        api.setCsrf("a")
        await server.answer(200, #"{"ok":true}"#)
        try await container.session.logout()
        await server.answer(200, "{}")
        try await api.warm("/api/c")
        #expect(await server.requests.last?.value(forHTTPHeaderField: "Cookie") == nil)
    }

    @Test func lesCookiesRestentDansLeTrousseau() throws {
        let keychain = Keychain(service: "test-\(UUID().uuidString)")
        let cookies = PanelCookies(keychain: keychain)
        let save = { (header: String) in
            cookies.save(HTTPURLResponse(
                url: URL(string: FakePanel.origin)!, statusCode: 200, httpVersion: nil, headerFields: ["Set-Cookie": header]
            )!)
        }
        save("__Host-session=s%3D1; Max-Age=600; Path=/; HttpOnly; Secure; SameSite=Lax")
        #expect(PanelCookies(keychain: keychain).header == "__Host-session=s%3D1")
        save("__Host-session=; Max-Age=0; Path=/")
        #expect(cookies.header == nil)
        #expect(PanelCookies(keychain: keychain).header == nil)
    }

    @Test func plusieursCookiesDansUnSeulEnTete() {
        let header = "a=1; Expires=Wed, 21 Oct 2026 07:28:00 GMT; Path=/, b=x=y; Max-Age=0,c=; Path=/"
        #expect(PanelCookie.parse(header, now: 1000) == [
            PanelCookie(name: "a", value: "1", expiresAt: nil),
            PanelCookie(name: "b", value: "x=y", expiresAt: 0),
            PanelCookie(name: "c", value: "", expiresAt: nil),
        ])
    }

    @Test func ceQuiNEstJamaisEnregistreSurLAppareil() {
        let never = [
            "/api/auth/csrf", "/api/app/release", "/api/gmail/threads/abc", "/api/gmail/messages/a/attachments/1",
            "/api/ecoledirecte/files/PJ/1?name=a", "/api/ai", "/api/ai/settings", "/api/push", "/api/auth/invitation/x",
            "/api/revision/availability?examDate=2027-01-01", "/api/account/avatar?v=1", "/api/gmail/image?u=x",
        ]
        for path in never { #expect(!OfflinePolicy.isStorable(path), "\(path)") }
        for path in ["/api/tasks", "/api/gmail/threads?label=INBOX", "/api/auth/session", "/api/ecoledirecte/notes"] {
            #expect(OfflinePolicy.isStorable(path), "\(path)")
        }
    }

    @Test func uneReponseDemandeeAvantLaDeconnexionNEstPlusEnregistreeApres() async {
        let cache = ResponseCache(directory: .temporaryDirectory.appending(path: UUID().uuidString))
        await cache.write("/a", Data("1".utf8), generation: cache.generation)
        #expect(await cache.read("/a")?.body == Data("1".utf8))
        let before = cache.generation
        cache.clear()
        #expect(await cache.read("/a") == nil)
        await cache.write("/a", Data("2".utf8), generation: before)
        #expect(await cache.read("/a") == nil)
    }

    @Test func fileDAttenteCeQuiChangePendantLEnvoiEstGarde() {
        var pending = Pending()
        pending.setHomework(.pronote, 1, true)
        pending.setHomework(.pronote, 2, true)
        pending.setTask("t", .done)
        #expect(pending.count == 3)
        pending.setHomework(.pronote, 2, false)
        pending.removeHomework(.pronote, [1: true, 2: true])
        pending.removeTask("t", .done)
        #expect(pending.homework(of: .pronote) == [2: false])
        #expect(pending.count == 1)
        #expect(pending.homework(of: .ecoleDirecte).isEmpty)
    }

    @Test func adresses() {
        #expect(query(["a": nil, "b": 2, "c": "é &", "d": Day(2027, 1, 4)]) == "?b=2&c=%C3%A9%20%26&d=2027-01-04")
        let year: String? = nil
        #expect(query(["year": year]).isEmpty)
        #expect(encode("a/b?") == "a%2Fb%3F")
    }

    @Test func nomsDeFichiers() {
        #expect(FileNames.clean("Contrôle n° 3.pdf") == "Contrôle n° 3.pdf")
        #expect(FileNames.clean("/../etc/passwd") == "_.._etc_passwd")
        #expect(FileNames.clean("a\\b\u{0}c.txt") == "a_b_c.txt")
        #expect(FileNames.clean("..htaccess") == "htaccess")
        #expect(FileNames.clean("  ") == "fichier")
        let long = FileNames.clean(String(repeating: "é", count: 200) + ".pdf")
        #expect(long.count == 120 && long.hasSuffix(".pdf"))
    }
}
