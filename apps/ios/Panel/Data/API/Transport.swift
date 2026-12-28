import Foundation

/// Ce qui porte les requêtes : le réseau, ou les réponses enregistrées des tests et des captures.
protocol Transport: Sendable {
    func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse)
}

/// Réseau, sans cookies ni cache du système : `PanelCookies` et `ResponseCache` s'en chargent.
final class NetworkTransport: NSObject, Transport, URLSessionTaskDelegate {
    private let session: URLSession = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        configuration.urlCache = nil
        configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
        // Les réponses de l'IA reliée peuvent prendre du temps.
        configuration.timeoutIntervalForRequest = 90
        return URLSession(configuration: configuration)
    }()

    func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        let (data, response) = try await session.data(for: request, delegate: self)
        guard let response = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
        return (data, response)
    }

    /// L'API ne redirige jamais : la session ne doit pas partir vers une autre adresse.
    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest,
        completionHandler: @escaping @Sendable (URLRequest?) -> Void
    ) {
        completionHandler(nil)
    }
}
