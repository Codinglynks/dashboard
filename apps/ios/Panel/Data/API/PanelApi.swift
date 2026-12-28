import Foundation

/// Refus de l'API qui changent l'écran affiché, et non une simple erreur.
enum AccessRefusal: Sendable {
    case signedOut, privacy, totpSetup
}

/// Donnée lue, et si elle vient de la copie enregistrée sur l'appareil.
struct Read<Value> {
    let value: Value
    let saved: Bool
}

extension Read: Sendable where Value: Sendable {}

/// Client de l'API de Panel, équivalent d'`apps/web/src/api.ts` et du service worker du site : cookies de session, jeton
/// CSRF, réseau d'abord puis copie enregistrée.
@MainActor
final class PanelApi {
    private static let busyRetries = 3

    let origin: String
    private let transport: any Transport
    private let cookies: PanelCookies
    private let cache: ResponseCache
    private let connectivity: Connectivity
    private var csrf: String?

    /// Redemande le mot de passe quand l'API l'exige ; vrai : la requête est renvoyée.
    var onPasswordRequired: () async -> Bool = { false }
    var onRefusal: (AccessRefusal) -> Void = { _ in }

    init(origin: String, transport: any Transport, cookies: PanelCookies, cache: ResponseCache, connectivity: Connectivity) {
        self.origin = origin
        self.transport = transport
        self.cookies = cookies
        self.cache = cache
        self.connectivity = connectivity
    }

    func setCsrf(_ token: String?) {
        csrf = token
    }

    // MARK: - Lectures

    func get<Value: Decodable & Sendable>(_ path: String, as type: Value.Type = Value.self) async throws -> Value {
        try await read(path, as: type).value
    }

    func read<Value: Decodable & Sendable>(_ path: String, as type: Value.Type = Value.self) async throws -> Read<Value> {
        guard OfflinePolicy.isStorable(path) else {
            let data = try await retryBusy { try await self.fetch("GET", path, nil) }
            return try await Read(value: decode(data), saved: false)
        }
        // Le réseau continue en fond après le délai : la copie sera à jour la prochaine fois.
        let request = Task { () -> Result<Data, any Error> in
            do {
                let generation = cache.generation
                let data = try await retryBusy { try await self.fetch("GET", path, nil) }
                await cache.write(path, data, generation: generation)
                return .success(data)
            } catch {
                return .failure(error)
            }
        }
        let answer = try await wait(for: request, atMost: OfflinePolicy.timeout)
        var isOffline = true
        switch answer {
        case .success(let data):
            return try await Read(value: decode(data), saved: false)
        case .failure(let error):
            guard let refusal = error as? ApiError, OfflinePolicy.shouldFallBack(refusal.status) else { throw error }
            isOffline = refusal.isOffline
        case nil:
            break
        }
        if let saved = await cache.read(path) {
            if isOffline { connectivity.report(offline: true, savedAt: saved.at) }
            return try await Read(value: decode(saved.body), saved: true)
        }
        guard let late = try await wait(for: request, atMost: nil) else { throw CancellationError() }
        return try await Read(value: decode(late.get()), saved: false)
    }

    /// Lit une page pour en garder la copie seulement.
    func warm(_ path: String) async throws {
        _ = try await read(path, as: Done.self)
    }

    func saved(_ path: String) async -> SavedResponse? { await cache.read(path) }

    /// Première réponse, ou nil après le délai. L'écran fermé, l'attente s'arrête mais la requête continue.
    private func wait<Value: Sendable>(for task: Task<Value, Never>, atMost delay: Duration?) async throws -> Value? {
        let (answers, continuation) = AsyncStream<Value?>.makeStream()
        Task { continuation.yield(await task.value) }
        let timer = delay.map { delay in
            Task {
                try? await Task.sleep(for: delay)
                continuation.yield(nil)
            }
        }
        defer { timer?.cancel() }
        for await answer in answers { return answer }
        throw CancellationError()
    }

    // MARK: - Écritures

    func post<Value: Decodable & Sendable>(_ path: String, _ body: JSON = [:], as type: Value.Type = Value.self) async throws -> Value {
        try await send("POST", path, body)
    }

    func put<Value: Decodable & Sendable>(_ path: String, _ body: JSON, as type: Value.Type = Value.self) async throws -> Value {
        try await send("PUT", path, body)
    }

    func patch<Value: Decodable & Sendable>(_ path: String, _ body: JSON, as type: Value.Type = Value.self) async throws -> Value {
        try await send("PATCH", path, body)
    }

    func delete<Value: Decodable & Sendable>(_ path: String, as type: Value.Type = Value.self) async throws -> Value {
        try await send("DELETE", path, nil)
    }

    func post(_ path: String, _ body: JSON = [:]) async throws {
        _ = try await send("POST", path, body) as Done
    }

    func put(_ path: String, _ body: JSON) async throws {
        _ = try await send("PUT", path, body) as Done
    }

    func patch(_ path: String, _ body: JSON) async throws {
        _ = try await send("PATCH", path, body) as Done
    }

    func delete(_ path: String) async throws {
        _ = try await send("DELETE", path, nil) as Done
    }

    private func send<Value: Decodable & Sendable>(_ method: String, _ path: String, _ body: JSON?) async throws -> Value {
        let data = body?.data
        do {
            return try await decode(sendWithCsrf(method, path, data))
        } catch let error as ApiError where error.code == "password_confirmation_required" {
            guard await onPasswordRequired() else { throw error }
            return try await decode(sendWithCsrf(method, path, data))
        }
    }

    /// Jeton CSRF périmé : un seul nouvel essai.
    private func sendWithCsrf(_ method: String, _ path: String, _ body: Data?) async throws -> Data {
        do {
            return try await fetch(method, path, body)
        } catch let error as ApiError where error.status == 403 && error.code == "csrf" {
            csrf = nil
            return try await fetch(method, path, body)
        }
    }

    private struct CsrfToken: Decodable {
        let csrfToken: String
    }

    private func loadCsrf() async throws -> String {
        if let csrf { return csrf }
        let answer: CsrfToken = try await decode(fetch("GET", "/api/auth/csrf", nil))
        csrf = answer.csrfToken
        return answer.csrfToken
    }

    // MARK: - Requêtes

    private struct BusyError: Error {
        let error: ApiError
        let seconds: Int
    }

    /// Lectures refusées faute de place (503 avec `Retry-After`, ex. Pronote occupé) : quelques nouveaux essais.
    private func retryBusy(_ run: () async throws -> Data) async throws -> Data {
        for _ in 0..<Self.busyRetries {
            do {
                return try await run()
            } catch let busy as BusyError {
                try await Task.sleep(for: .seconds(min(10, busy.seconds)))
            }
        }
        do {
            return try await run()
        } catch let busy as BusyError {
            throw busy.error
        }
    }

    private func fetch(_ method: String, _ path: String, _ body: Data?) async throws -> Data {
        var request = request(method, path)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let body {
            request.httpBody = body
            request.setValue("application/json; charset=utf-8", forHTTPHeaderField: "Content-Type")
        }
        if method != "GET" { try await request.setValue(loadCsrf(), forHTTPHeaderField: "X-CSRF-Token") }
        let (data, response) = try await execute(request, method)
        connectivity.report(offline: false)
        if (200...299).contains(response.statusCode) { return data }
        let error = ApiError(status: response.statusCode, body: data)
        reportRefusal(error, path)
        if method == "GET", error.status == 503,
           let seconds = response.value(forHTTPHeaderField: "Retry-After").flatMap({ Int($0) }), seconds > 0 {
            throw BusyError(error: error, seconds: seconds)
        }
        throw error
    }

    private func reportRefusal(_ error: ApiError, _ path: String) {
        switch (error.status, error.code) {
        // Une connexion refusée répond aussi 401 : il n'y a alors pas de session à fermer.
        case (401, "unauthorized") where !path.hasPrefix("/api/auth/"): onRefusal(.signedOut)
        case (403, "privacy_not_accepted"): onRefusal(.privacy)
        case (403, "totp_setup_required"): onRefusal(.totpSetup)
        default: break
        }
    }

    private func request(_ method: String, _ path: String) -> URLRequest {
        // Les chemins sont écrits par l'application, leurs valeurs encodées par `query` et `encode`.
        var request = URLRequest(url: URL(string: origin + path) ?? URL(string: origin)!)
        request.httpMethod = method
        request.setValue("1", forHTTPHeaderField: "X-Panel-Privacy-Consent")
        if let header = cookies.header { request.setValue(header, forHTTPHeaderField: "Cookie") }
        return request
    }

    private func execute(_ request: URLRequest, _ method: String) async throws -> (Data, HTTPURLResponse) {
        do {
            let answer = try await transport.send(request)
            cookies.save(answer.1)
            return answer
        } catch {
            if Task.isCancelled || (error as? URLError)?.code == .cancelled { throw CancellationError() }
            throw offline(method)
        }
    }

    private func offline(_ method: String) -> ApiError {
        connectivity.report(offline: true)
        let message = if connectivity.hasNetwork {
            "Impossible de joindre le serveur"
        } else if method == "GET" {
            "Vous êtes hors ligne et ces données n’ont pas encore été enregistrées sur cet appareil."
        } else {
            "Vous êtes hors ligne : réessayez une fois la connexion rétablie."
        }
        return ApiError(status: 0, code: ApiError.network, message: message)
    }

    // MARK: - Fichiers

    /// Fichier ou image (pièce jointe, document, photo) : jamais gardé en copie hors ligne.
    func file(_ path: String) async throws -> (data: Data, type: String) {
        let (data, response) = try await execute(request("GET", path), "GET")
        guard (200...299).contains(response.statusCode) else { throw ApiError(status: response.statusCode, body: data) }
        return (data, response.value(forHTTPHeaderField: "Content-Type") ?? "")
    }

    // MARK: - Décodage

    @concurrent
    private nonisolated func decode<Value: Decodable & Sendable>(_ data: Data) async throws -> Value {
        do {
            return try JSONDecoder().decode(Value.self, from: data)
        } catch {
            throw ApiError(status: 200, code: "invalid_response", message: "Réponse inattendue du serveur")
        }
    }
}

/// « ?folder=received&classeur=0 » ; une valeur nil est omise.
func query(_ parameters: KeyValuePairs<String, Any?>) -> String {
    let parts = parameters.compactMap { key, value in value.map { "\(key)=\(encode("\($0)"))" } }
    return parts.isEmpty ? "" : "?" + parts.joined(separator: "&")
}

private let unreserved = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._*")

func encode(_ value: String) -> String { value.addingPercentEncoding(withAllowedCharacters: unreserved) ?? "" }
