import Foundation

enum NoteBlock: Equatable, Hashable, Sendable {
    case heading(String)
    case paragraph(String)
    case item(String)
}

/// Notes d'une release (Markdown), avec les règles des patch notes du site (apps/web/src/panel/releases/notes.ts).
func parseReleaseNotes(_ markdown: String, whatsNew: String = "Nouveautés") -> [NoteBlock] {
    var blocks: [NoteBlock] = []
    var isParagraphOpen = false
    let text = replace(markdown, #"<!--[\s\S]*?-->"#, "")
    for line in text.split(separator: "\n", omittingEmptySubsequences: false).map(String.init) {
        let heading = line.firstMatch(of: #/^\s*#{1,6}\s+(.*)$/#).map { String($0.output.1) }
        let item = line.firstMatch(of: #/^\s*(?:[-*+]|\d+[.)])\s+(.*)$/#).map { String($0.output.1) }
        let content = plain(heading ?? item ?? line)
        let isIgnored = content.isEmpty
            || content.wholeMatch(of: #/(?:Full Changelog\s*:.*|[-*_]{3,})/#.ignoresCase()) != nil
        if isIgnored {
            isParagraphOpen = false
            continue
        }
        if heading != nil {
            blocks.append(.heading(content == "What's Changed" ? whatsNew : content))
        } else if item != nil {
            blocks.append(.item(content))
        } else if isParagraphOpen, case .paragraph(let last) = blocks.last {
            blocks[blocks.count - 1] = .paragraph("\(last) \(content)")
        } else {
            blocks.append(.paragraph(content))
        }
        isParagraphOpen = heading == nil && item == nil
    }
    return blocks
}

/// Texte brut : ni lien, ni image, ni mise en forme, ni auteur ajouté par GitHub.
private func plain(_ markdown: String) -> String {
    let rules = [
        (#"!\[[^\]]*\]\([^)]*\)"#, ""), (#"\[([^\]]*)\]\([^)]*\)"#, "$1"), (#" by @\S+ in https?://\S+"#, ""),
        (#"\*\*|__|`"#, ""), ("<[^>]+>", ""),
    ]
    return rules.reduce(markdown) { replace($0, $1.0, $1.1) }.trimmed
}

private func replace(_ text: String, _ pattern: String, _ template: String) -> String {
    text.replacingOccurrences(of: pattern, with: template, options: .regularExpression)
}
