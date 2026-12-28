import CryptoKit
import Foundation
import Synchronization

struct SavedResponse: Sendable {
    /// Millisecondes depuis 1970.
    let at: Int
    let body: Data
}

/// Dernière réponse de chaque lecture, dans le stockage privé. Vidé à la déconnexion et au changement de compte.
final class ResponseCache: Sendable {
    private let directory: URL
    private let cleared = Mutex(0)

    init(directory: URL) {
        self.directory = directory
    }

    /// Change à chaque vidage : une réponse demandée avant n'est plus enregistrée après.
    var generation: Int { cleared.withLock { $0 } }

    @concurrent
    func read(_ path: String) async -> SavedResponse? {
        guard let data = try? Data(contentsOf: file(path)),
              let end = data.firstIndex(of: UInt8(ascii: "\n")),
              let at = Int(String(decoding: data[..<end], as: UTF8.self))
        else { return nil }
        return SavedResponse(at: at, body: Data(data[data.index(after: end)...]))
    }

    /// Stockage plein : la donnée reste affichée, sans copie hors ligne.
    @concurrent
    func write(_ path: String, _ body: Data, generation: Int) async {
        guard prepare() else { return }
        let temporary = directory.appending(path: "\(UUID().uuidString).tmp")
        let content = Data("\(Date().millis)\n".utf8) + body
        do {
            try content.write(to: temporary, options: .completeFileProtectionUntilFirstUserAuthentication)
        } catch {
            try? FileManager.default.removeItem(at: temporary)
            return
        }
        let kept = cleared.withLock { current in
            current == generation && rename(temporary.path(percentEncoded: false), file(path).path(percentEncoded: false)) == 0
        }
        if !kept { try? FileManager.default.removeItem(at: temporary) }
    }

    func clear() {
        cleared.withLock { current in
            current += 1
            try? FileManager.default.removeItem(at: directory)
        }
    }

    /// Dossier exclu des sauvegardes de l'iPhone.
    private func prepare() -> Bool {
        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            var folder = directory
            try folder.setResourceValues(values)
            return true
        } catch {
            return false
        }
    }

    private func file(_ path: String) -> URL {
        let digest = SHA256.hash(data: Data(path.utf8))
        return directory.appending(path: digest.map { String(format: "%02x", $0) }.joined())
    }
}
