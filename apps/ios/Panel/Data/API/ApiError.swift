import Foundation

/// Refus ou absence de réponse de Panel. `status` vaut 0 si la requête n'a pas pu partir.
struct ApiError: Error, Equatable, Sendable {
    static let network = "network"

    let status: Int
    let code: String
    let message: String
    var issues: [String] = []

    var isOffline: Bool { status == 0 && code == ApiError.network }

    /// Jeton École Directe ou Pronote expiré : il faut se reconnecter à l'école.
    var isSchoolReauth: Bool { status == 409 && code == "reauth_required" }

    var isSchoolNotLinked: Bool { status == 404 && (code == "ed_not_linked" || code == "pronote_not_linked") }
}

extension ApiError {
    private struct Body: Decodable {
        struct Problem: Decodable {
            var code: String?
            var message: String?
            @OrDefault var issues: [Issue] = []
        }

        struct Issue: Decodable {
            var message: String?
        }

        let error: Problem
    }

    /// Erreur décrite par la réponse de l'API.
    init(status: Int, body: Data) {
        let problem = try? JSONDecoder().decode(Body.self, from: body).error
        self.init(
            status: status,
            code: problem?.code ?? "http_\(status)",
            message: problem?.message ?? "Une erreur est survenue",
            issues: problem?.issues.compactMap(\.message) ?? []
        )
    }
}

extension Error {
    var userMessage: String {
        guard let error = self as? ApiError else { return "Une erreur est survenue" }
        return error.issues.isEmpty ? error.message : error.issues.joined(separator: " · ")
    }

    var isOffline: Bool { (self as? ApiError)?.isOffline == true }
}
