import Foundation

/* Contenus HTML de l'école (devoirs, messages), encodés en base64. */

func decodeSchoolHtml(_ content: String) -> String {
    if content.isBlank { return "" }
    let html = decodeBase64(content).map { String(decoding: $0, as: UTF8.self) } ?? content
    // École Directe échappe une fois de trop, comme le corrige Ecole Directe Plus.
    return unescapeOnce(html).replacingOccurrences(of: hidden, with: "", options: .regularExpression)
}

private let hidden = #"(?is)<(script|style|head|title)\b.*?</\1\s*>|<!--.*?-->"#

/// Comme `Base64.getMimeDecoder()` d'Android : les autres caractères sont ignorés et le « = » final est facultatif.
/// `Data(base64Encoded:)` refuserait un contenu sans ce « = ».
private func decodeBase64(_ text: String) -> [UInt8]? {
    let equal = UInt8(ascii: "=")
    let bytes = Array(text.utf8)
    let end = bytes.firstIndex(of: equal) ?? bytes.count
    let values = bytes[..<end].compactMap(sixBits)
    let padding = bytes[end...]
    let rest = values.count % 4
    if rest == 1 || padding.contains(where: { sixBits($0) != nil }) { return nil }
    if !padding.isEmpty {
        if rest == 0 { return nil }
        if rest == 2, padding.dropFirst().first != equal { return nil }
    }
    var decoded: [UInt8] = []
    decoded.reserveCapacity(values.count * 3 / 4)
    var buffer = 0
    var bits = 0
    for value in values {
        buffer = (buffer << 6 | value) & 0xFFFF
        bits += 6
        if bits >= 8 {
            bits -= 8
            decoded.append(UInt8(truncatingIfNeeded: buffer >> bits))
        }
    }
    return decoded
}

private func sixBits(_ byte: UInt8) -> Int? {
    switch byte {
    case UInt8(ascii: "A")...UInt8(ascii: "Z"): return Int(byte) - 65
    case UInt8(ascii: "a")...UInt8(ascii: "z"): return Int(byte) - 71
    case UInt8(ascii: "0")...UInt8(ascii: "9"): return Int(byte) + 4
    case UInt8(ascii: "+"): return 62
    case UInt8(ascii: "/"): return 63
    default: return nil
    }
}

private func unescapeOnce(_ text: String) -> String {
    let entities = [("&lt;", "<"), ("&gt;", ">"), ("&quot;", "\""), ("&#39;", "'"), ("&amp;", "&")]
    var result = text
    for (entity, character) in entities {
        result = result.replacingOccurrences(of: entity, with: character, options: .literal)
    }
    return result
}

/// Matière sans accent ni ponctuation, pour comparer un cours et un devoir (sorters.js d'Ecole Directe Plus).
func normalizedSubject(_ value: String) -> String {
    let kept = value.decomposedStringWithCanonicalMapping.utf8.filter { byte in
        switch byte {
        case UInt8(ascii: "a")...UInt8(ascii: "z"), UInt8(ascii: "A")...UInt8(ascii: "Z"): true
        case UInt8(ascii: "0")...UInt8(ascii: "9"): true
        default: false
        }
    }
    return String(decoding: kept, as: UTF8.self).uppercased()
}

func sameCourse(
    _ homeworkCode: String,
    _ homeworkSubject: String,
    _ courseCode: String,
    _ courseSubject: String
) -> Bool {
    let code = normalizedSubject(homeworkCode)
    if !code.isEmpty, code == normalizedSubject(courseCode) { return true }
    let first = normalizedSubject(homeworkSubject)
    let second = normalizedSubject(courseSubject)
    if first.isEmpty || second.isEmpty { return false }
    if first == second { return true }
    return min(first.count, second.count) >= 5 && (first.hasPrefix(second) || second.hasPrefix(first))
}

/// Mots courants des matières : les capitales arrivent sans accent.
private let accents: [String: String] = {
    let words = [
        "mathématiques", "français", "géographie", "littérature", "économie", "économiques", "éducation",
        "enseignement", "scientifique", "spécialité", "numérique", "numériques", "sciences", "géopolitique",
        "théâtre", "itinéraire", "méthodologie", "électricité", "ingénieur", "étude", "études", "littéraire",
        "générale", "général", "société", "vie", "européenne", "algèbre", "géométrie", "mécanique",
    ]
    return Dictionary(words.map { (withoutAccents($0), $0) }, uniquingKeysWith: { _, last in last })
}()

/// « MATHEMATIQUES » → « Mathématiques » : les matières arrivent en capitales, lourdes à lire en liste.
func subjectTitle(_ value: String) -> String {
    let text = value.trimmed
    if text.count <= 4 || text != text.uppercased(with: french) { return text }
    let words = text.lowercased(with: french).components(separatedBy: " ").map { word -> String in
        if word.count <= 2 { return word }
        let parts = word.components(separatedBy: "-").map { capitalized(accents[$0] ?? $0) }
        return parts.joined(separator: "-")
    }
    return capitalized(words.joined(separator: " "))
}
