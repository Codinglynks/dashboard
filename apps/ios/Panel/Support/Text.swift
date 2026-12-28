import Foundation

extension StringProtocol {
    var isBlank: Bool { allSatisfy(\.isWhitespace) }

    var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
}

extension String {
    func ifBlank(_ other: @autoclosure () -> String) -> String { isBlank ? other() : self }

    /// Nil si le texte est vide ou ne contient que des espaces.
    var nonBlank: String? { isBlank ? nil : self }

    var nonEmpty: String? { isEmpty ? nil : self }
}

func capitalized(_ text: String) -> String {
    text.prefix(1).uppercased(with: french) + text.dropFirst()
}

let french = Locale(identifier: "fr_FR")
