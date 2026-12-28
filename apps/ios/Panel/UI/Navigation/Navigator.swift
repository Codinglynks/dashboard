import SwiftUI

/// Onglets : mêmes règles que la barre du site sur mobile (apps/web/src/panel/mobile/navigation.ts).
enum AppTab: String, CaseIterable, Identifiable, Sendable {
    case home, notebook, agenda, grades, mail, more

    var id: String { rawValue }

    var label: String {
        switch self {
        case .home: "Accueil"
        case .notebook: "Cahier"
        case .agenda: "Agenda"
        case .grades: "Notes"
        case .mail: "Mail"
        case .more: "Plus"
        }
    }

    var icon: String {
        switch self {
        case .home: "house"
        case .notebook: "book"
        case .agenda: "calendar"
        case .grades: "chart.bar"
        case .mail: "envelope"
        case .more: "ellipsis"
        }
    }
}

/// Page ouverte par-dessus un onglet.
enum Route: Hashable, Sendable {
    /// Devoir ou contenu de séance.
    case homework(Day, Int)
    case messages
    /// Message de l'école ; `folder` : dossier d'où il est ouvert.
    case message(Int, folder: String = "received", sent: Bool = false)
    case gmail
    case mailThread(String, label: String = "INBOX")
    case schoolLife
    case documents
    case settings
    case settingsSection(String)
    case patchNotes
}

/// Rédaction, dans une feuille.
enum Draft: Hashable, Identifiable, Sendable {
    /// Nouveau message, ou réponse à une personne.
    case message(subject: String = "", to: Recipient? = nil, isReply: Bool = false)
    /// Nouveau mail, ou réponse au message `replyTo`.
    case mail(to: String = "", subject: String = "", replyTo: String? = nil)

    var id: Self { self }
}

extension Integrations {
    var gmailAvailable: Bool { google.enabled && google.gmailEnabled }

    var tabs: [AppTab] {
        var tabs: [AppTab] = [.home, .notebook, .agenda]
        if school.linked { tabs.append(.grades) } else if gmailAvailable { tabs.append(.mail) }
        return tabs + [.more]
    }
}

/// Page : un onglet, et ce qui est ouvert par-dessus.
struct Destination: Equatable, Sendable {
    let tab: AppTab
    var path: [Route] = []
}

/// Page choisie pour l'ouverture, si elle est disponible (resolveHomePage de packages/shared).
func homeDestination(_ page: String, _ linked: Integrations) -> Destination {
    let isReady = switch page {
    case "homeworks", "agenda": true
    case "grades", "messaging": linked.school.linked
    case "gmail": linked.google.hasGmail && linked.google.linked
    default: false
    }
    return (isReady ? destination("/app/-/\(page)", linked) : nil) ?? Destination(tab: .home)
}

/// Page d'une notification : `/app/-/<page>[/<section>]`.
func destination(_ url: String, _ linked: Integrations) -> Destination? {
    let path = url.prefix { $0 != "#" && $0 != "?" }
    let parts = path.split(separator: "/").map(String.init)
    guard parts.count >= 3, parts[0] == "app" else { return nil }
    switch parts[2] {
    case "dashboard": return Destination(tab: .home)
    case "homeworks", "tasks": return Destination(tab: .notebook)
    case "agenda", "timetable": return Destination(tab: .agenda)
    case "grades": return linked.school.linked ? Destination(tab: .grades) : Destination(tab: .home)
    case "messaging": return Destination(tab: .more, path: [.messages])
    // Avec une école, Gmail s'ouvre depuis « Plus » ; sans elle, il a son onglet.
    case "gmail": return linked.tabs.contains(.mail) ? Destination(tab: .mail) : Destination(tab: .more, path: [.gmail])
    case "account": return Destination(tab: .more, path: [.settings, .settingsSection("compte")])
    case "more": return Destination(tab: .more)
    case "settings":
        return Destination(tab: .more, path: [.settings] + parts.dropFirst(3).prefix(1).map { .settingsSection($0) })
    default: return nil
    }
}

/// Page affichée : onglet choisi et pile de chaque onglet.
@MainActor
@Observable
final class Navigator {
    var tab: AppTab
    var paths: [AppTab: [Route]] = [:]
    var draft: Draft?

    init(_ start: Destination) {
        tab = start.tab
        paths[start.tab] = start.path
    }

    func open(_ route: Route) {
        if paths[tab]?.last != route { paths[tab, default: []].append(route) }
    }

    func open(_ destination: Destination) {
        tab = destination.tab
        paths[destination.tab] = destination.path
    }

    func select(_ tab: AppTab) {
        self.tab = tab
    }

    func back() {
        _ = paths[tab]?.popLast()
    }

    func path(_ tab: AppTab) -> Binding<[Route]> {
        Binding { self.paths[tab] ?? [] } set: { self.paths[tab] = $0 }
    }
}
