import SwiftUI

/// Énoncé, contenu de séance ou message de l'école : leur mise en forme HTML devient du texte natif.
struct SchoolText: View {
    let content: String

    init(_ content: String) {
        self.content = content
    }

    var body: some View {
        Text(HtmlText.parse(decodeSchoolHtml(content)))
            .textSelection(.enabled)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Énoncé sur une ligne, pour les listes.
func plainText(_ content: String) -> String {
    String(HtmlText.parse(decodeSchoolHtml(content)).characters).split(whereSeparator: \.isWhitespace).joined(separator: " ")
}

/// HTML simple en texte natif : paragraphes, listes, gras, italique, souligné et liens. Les images sont retirées.
enum HtmlText {
    private struct Style {
        var bold = 0
        var italic = 0
        var underline = 0
        var strike = 0
        var links: [URL?] = []
    }

    static func parse(_ html: String) -> AttributedString {
        var builder = Builder()
        var rest = Substring(html)
        while let open = rest.firstIndex(of: "<") {
            builder.append(rest[..<open])
            let after = rest.index(after: open)
            // « 3 < 5 » : un chevron seul reste du texte.
            guard let first = rest[after...].first, first.isLetter || first == "/" || first == "!",
                  let close = rest[after...].firstIndex(of: ">")
            else {
                builder.append("<")
                rest = rest[after...]
                continue
            }
            builder.tag(rest[after..<close])
            rest = rest[rest.index(after: close)...]
        }
        builder.append(rest)
        return builder.result
    }

    private struct Builder {
        private var output = AttributedString()
        private var style = Style()
        /// Listes ouvertes ; nombre : prochain numéro d'une liste ordonnée.
        private var lists: [Int?] = []
        private var breaks = 0
        private var hasText = false
        private var needsSpace = false

        var result: AttributedString { output }

        mutating func append(_ text: some StringProtocol) {
            for part in split(decodeEntities(String(text))) {
                if part.isSpace {
                    needsSpace = hasText && breaks == 0
                } else {
                    write(part.text)
                }
            }
        }

        /// Suites d'espaces et de mots : comme dans une page web, plusieurs espaces n'en font qu'un.
        private func split(_ text: String) -> [(text: String, isSpace: Bool)] {
            var parts: [(text: String, isSpace: Bool)] = []
            for character in text {
                let isSpace = character.isWhitespace && character != "\u{A0}"
                if parts.last?.isSpace == isSpace {
                    parts[parts.count - 1].text.append(character)
                } else {
                    parts.append((String(character), isSpace))
                }
            }
            return parts
        }

        private mutating func write(_ text: String) {
            if hasText, breaks > 0 { output += AttributedString(String(repeating: "\n", count: min(breaks, 2))) }
            var run = AttributedString(needsSpace ? " \(text)" : text)
            var intent: InlinePresentationIntent = []
            if style.bold > 0 { intent.insert(.stronglyEmphasized) }
            if style.italic > 0 { intent.insert(.emphasized) }
            if style.strike > 0 { intent.insert(.strikethrough) }
            if !intent.isEmpty { run.inlinePresentationIntent = intent }
            if style.underline > 0 { run.underlineStyle = .single }
            if let link = style.links.last ?? nil { run.link = link }
            output += run
            breaks = 0
            needsSpace = false
            hasText = true
        }

        private mutating func lineBreak(_ count: Int) {
            needsSpace = false
            if hasText { breaks = max(breaks, count) }
        }

        mutating func tag(_ content: Substring) {
            let isClosing = content.first == "/"
            let name = content.drop { $0 == "/" }.prefix { $0.isLetter || $0.isNumber }.lowercased()
            let change = isClosing ? -1 : 1
            switch name {
            case "br":
                needsSpace = false
                if hasText { breaks += 1 }
            case "p", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "table":
                lineBreak(2)
                if name.first == "h" { style.bold = max(0, style.bold + change) }
            case "div", "tr", "section", "article", "header", "footer":
                lineBreak(1)
            case "td", "th":
                if isClosing { append(" ") }
            case "ul", "ol":
                lineBreak(lists.isEmpty ? 2 : 1)
                if isClosing { _ = lists.popLast() } else { lists.append(name == "ol" ? 1 : nil) }
            case "li":
                lineBreak(1)
                if !isClosing { bullet() }
            case "b", "strong": style.bold = max(0, style.bold + change)
            case "i", "em": style.italic = max(0, style.italic + change)
            case "u", "ins": style.underline = max(0, style.underline + change)
            case "s", "strike", "del": style.strike = max(0, style.strike + change)
            case "a":
                if isClosing { _ = style.links.popLast() } else { style.links.append(link(content)) }
            default:
                break
            }
        }

        private mutating func bullet() {
            let indent = String(repeating: "    ", count: max(0, lists.count - 1))
            if let last = lists.last, let number = last {
                lists[lists.count - 1] = number + 1
                write("\(indent)\(number).")
            } else {
                write("\(indent)•")
            }
            needsSpace = true
        }

        private func link(_ tag: Substring) -> URL? {
            let pattern = #/href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/#.ignoresCase()
            guard let match = tag.firstMatch(of: pattern),
                  let address = match.output.1 ?? match.output.2 ?? match.output.3,
                  let url = URL(string: decodeEntities(String(address)).trimmed),
                  ["http", "https", "mailto", "tel"].contains(url.scheme?.lowercased() ?? "")
            else { return nil }
            return url
        }
    }
}

/// Entités HTML : les plus courantes par leur nom, toutes par leur numéro.
func decodeEntities(_ text: String) -> String {
    guard text.contains("&") else { return text }
    var output = ""
    var rest = Substring(text)
    while let start = rest.firstIndex(of: "&") {
        output += rest[..<start]
        let tail = rest[rest.index(after: start)...]
        if let end = tail.prefix(12).firstIndex(of: ";"), let character = entity(tail[..<end]) {
            output += character
            rest = tail[tail.index(after: end)...]
        } else {
            output += "&"
            rest = tail
        }
    }
    return output + rest
}

private func entity(_ name: Substring) -> String? {
    if name.first == "#" {
        let number = name.dropFirst()
        let code = number.first.map { "xX".contains($0) } == true ? UInt32(number.dropFirst(), radix: 16) : UInt32(number)
        return code.flatMap(Unicode.Scalar.init).map { String($0) }
    }
    return entities[String(name)]
}

private let entities: [String: String] = [
    "amp": "&", "lt": "<", "gt": ">", "quot": "\"", "apos": "'", "nbsp": "\u{A0}",
    "eacute": "é", "egrave": "è", "ecirc": "ê", "euml": "ë", "agrave": "à", "acirc": "â", "auml": "ä", "aacute": "á",
    "ccedil": "ç", "ocirc": "ô", "ouml": "ö", "oacute": "ó", "ograve": "ò", "ucirc": "û", "ugrave": "ù", "uuml": "ü",
    "uacute": "ú", "icirc": "î", "iuml": "ï", "iacute": "í", "igrave": "ì", "ntilde": "ñ", "oelig": "œ", "aelig": "æ",
    "Eacute": "É", "Egrave": "È", "Ecirc": "Ê", "Agrave": "À", "Acirc": "Â", "Ccedil": "Ç", "Ocirc": "Ô", "Ucirc": "Û",
    "Icirc": "Î", "OElig": "Œ", "AElig": "Æ", "rsquo": "’", "lsquo": "‘", "ldquo": "“", "rdquo": "”", "laquo": "«",
    "raquo": "»", "hellip": "…", "ndash": "–", "mdash": "—", "middot": "·", "bull": "•", "deg": "°", "euro": "€",
    "times": "×", "divide": "÷", "plusmn": "±", "frac12": "½", "frac14": "¼", "frac34": "¾", "sup2": "²", "sup3": "³",
    "radic": "√", "pi": "π", "infin": "∞", "ne": "≠", "le": "≤", "ge": "≥", "asymp": "≈", "rarr": "→", "larr": "←",
    "rArr": "⇒", "hArr": "⇔", "isin": "∈", "alpha": "α", "beta": "β", "gamma": "γ", "delta": "δ", "Delta": "Δ",
    "theta": "θ", "lambda": "λ", "micro": "µ", "mu": "μ", "omega": "ω", "Omega": "Ω", "sect": "§", "copy": "©",
    "reg": "®", "trade": "™", "ensp": " ", "emsp": " ", "thinsp": "\u{2009}", "shy": "", "zwnj": "", "zwj": "",
]
