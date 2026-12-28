import Foundation

/* Règles de edp/gmail-adapter.ts et edp/recipients.ts. */

let gmailInbox = "INBOX"
let gmailTrash = "TRASH"
let gmailUnread = "UNREAD"

/// Libellés à ajouter et à retirer pour ranger une conversation.
struct LabelChange: Equatable, Sendable {
    var add: [String] = []
    var remove: [String] = []
}

/// Rien à retirer d'« Archivés » (absence de libellé) ni de « Envoyés » (géré par Gmail).
func moveChange(_ from: MailLabel?, _ to: String) -> LabelChange {
    guard let from, ["inbox", "trash", "user"].contains(from.kind), from.id != to else { return LabelChange(add: [to]) }
    return LabelChange(add: [to], remove: [from.id])
}

func replySubject(_ subject: String?) -> String {
    let subject = subject ?? ""
    let isReply = subject.range(of: #"^\s*re\s*:"#, options: [.regularExpression, .caseInsensitive]) != nil
    return isReply ? subject : "Re: \(subject)".trimmed
}

/// Première adresse d'un en-tête `To`.
func firstAddress(_ to: String?) -> String? {
    guard let to, let found = to.range(of: #"[^\s<>,"]+@[^\s<>,"]+"#, options: .regularExpression) else { return nil }
    return String(to[found])
}

func filterRecipients(_ recipients: [Recipient], _ search: String) -> [Recipient] {
    let query = searchable(search.trimmed)
    if query.isEmpty { return recipients }
    return recipients.filter { searchable("\($0.name) \($0.detail ?? "")").contains(query) }
}

/// Texte sans accent ni majuscule, pour les recherches.
func searchable(_ text: String) -> String { withoutAccents(text).lowercased() }

func withoutAccents(_ text: String) -> String {
    var letters = String.UnicodeScalarView()
    for scalar in text.decomposedStringWithCanonicalMapping.unicodeScalars {
        switch scalar.properties.generalCategory {
        case .nonspacingMark, .spacingMark, .enclosingMark: break
        default: letters.append(scalar)
        }
    }
    return String(letters)
}

/// Initiales affichées à la place d'une photo : « M. Fontaine » → « F », « Lucie Dupré » → « LD ».
func initials(_ name: String) -> String {
    let titles: Set<String> = ["m", "mme", "mlle", "mr"]
    let words = name.split { $0 == " " || $0 == "-" }
        .map { word -> String in String(word).filter(\.isLetter) }
        .filter { !$0.isEmpty && !titles.contains($0.lowercased()) }
    let kept = [words.first, words.dropFirst().last].compactMap(\.self)
    return kept.map { $0.prefix(1).uppercased(with: french) }.joined()
}

/// Date courte d'une liste : l'heure aujourd'hui, le jour sinon.
func fmtListDate(_ iso: String, _ zone: TimeZone) -> String {
    listDate(dayOf(iso, zone), PanelClock.today(zone)) ?? fmtTime(iso, zone)
}

/// Même chose pour les dates « AAAA-MM-JJ HH:MM:SS » de l'école.
func fmtSchoolListDate(_ value: String, _ zone: TimeZone) -> String {
    guard let date = dateOf(value) else { return "" }
    return listDate(date, PanelClock.today(zone)) ?? String(value.dropFirst(11).prefix(5))
}

/// « 4 janv. », ou « 4 janv. 2027 » une autre année ; nil aujourd'hui.
private func listDate(_ date: Day, _ today: Day) -> String? {
    if date == today { return nil }
    // « lun. 4 janv. » sans le jour de la semaine.
    let text = String(fmtDayShort(date).drop { $0 != " " }.dropFirst())
    return date.year == today.year ? text : "\(text) \(date.year)"
}

/// Mail sans mise en page : le texte natif suffit. Les autres gardent la leur, dans une vue verrouillée.
func isPlainMail(_ html: String) -> Bool {
    let layout = #"<(table|img|font|center|svg|picture)\b|\b(style|bgcolor|background|color)\s*="#
    return html.range(of: layout, options: [.regularExpression, .caseInsensitive]) == nil
}
