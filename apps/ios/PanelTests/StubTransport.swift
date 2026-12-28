import Foundation
@testable import Panel

/// Serveur de test : chaque requête reçoit la réponse suivante de la file.
actor StubTransport: Transport {
    private var answers: [(status: Int, body: String, headers: [String: String])] = []
    private(set) var requests: [URLRequest] = []
    private var isClosed = false

    func answer(_ status: Int, _ body: String, _ headers: [String: String] = [:]) {
        answers.append((status, body, headers))
    }

    func close() {
        isClosed = true
    }

    func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        if isClosed { throw URLError(.cannotConnectToHost) }
        requests.append(request)
        guard !answers.isEmpty else { throw URLError(.badServerResponse) }
        let next = answers.removeFirst()
        let response = HTTPURLResponse(
            url: request.url!, statusCode: next.status, httpVersion: "HTTP/1.1", headerFields: next.headers
        )!
        return (Data(next.body.utf8), response)
    }
}

extension AppContainer {
    /// Application neuve, avec son propre stockage.
    static func test(_ transport: any Transport) -> AppContainer {
        let name = "test-\(UUID().uuidString)"
        return AppContainer(
            origin: FakePanel.origin,
            transport: transport,
            name: name,
            defaults: UserDefaults(suiteName: name)!,
            watchesNetwork: false
        )
    }
}

extension FakePanel {
    static func recorded() throws -> FakePanel { try FakePanel(fixtures: TestData.fixtures) }
}
