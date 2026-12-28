import Foundation

/// Fichiers téléchargés pour être montrés ou partagés, dans un dossier temporaire.
struct FileStore: Sendable {
    private let directory: URL

    init(directory: URL = .temporaryDirectory.appending(path: "files")) {
        self.directory = directory
    }

    /// Chaque fichier a son dossier : deux fichiers du même nom ne se remplacent pas.
    func save(_ data: Data, name: String) throws -> URL {
        let folder = directory.appending(path: UUID().uuidString)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let url = folder.appending(path: FileNames.clean(name))
        try data.write(to: url, options: .completeFileProtectionUntilFirstUserAuthentication)
        return url
    }

    /// Au démarrage et à la déconnexion : rien ne reste des fichiers ouverts.
    func clear() {
        try? FileManager.default.removeItem(at: directory)
    }
}

enum FileNames {
    private static let maxLength = 120

    /// Nom sans chemin ni caractère refusé, extension gardée si le nom est trop long.
    static func clean(_ name: String) -> String {
        let refused = CharacterSet.controlCharacters.union(CharacterSet(charactersIn: "\\/:*?\"<>|"))
        let scalars = name.unicodeScalars.map { refused.contains($0) ? "_" : Character($0) }
        let safe = String(String(scalars).trimmed.drop { $0 == "." })
        if safe.isEmpty { return "fichier" }
        if safe.count <= maxLength { return safe }
        let dot = safe.lastIndex(of: ".")
        let ending = dot.map { String(safe[safe.index(after: $0)...].prefix(10)) } ?? ""
        return ending.isEmpty ? String(safe.prefix(maxLength)) : "\(safe.prefix(maxLength - ending.count - 1)).\(ending)"
    }
}
