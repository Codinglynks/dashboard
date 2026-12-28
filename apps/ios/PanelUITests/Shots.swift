import Foundation

/// Écran à capturer : page ouverte, puis éléments touchés. Mêmes scénarios que `Shots.kt` d'Android, sauf les fonds
/// d'écran, qui n'existent pas ici.
struct Shot {
    enum Network: String {
        /// Hors ligne dès l'ouverture, sans rien d'enregistré.
        case none
        /// Connexion perdue une fois la page affichée.
        case lost
    }

    let name: String
    var page: String?
    var taps: [String] = []
    var changes: [String: String] = [:]
    var network: Network?
    /// Données de la page encore attendues : silhouettes de chargement.
    var isLoading = false
    var textSize: String?
    /// Annonces et nouveautés de l'API factice, qui passent sinon devant tous les écrans.
    var showsStartup = false
    /// Aussi capturé sur iPad.
    var onTablet = false

    init(
        _ name: String, _ page: String? = nil, _ taps: [String] = [], changes: [String: String] = [:],
        network: Network? = nil, isLoading: Bool = false, textSize: String? = nil, showsStartup: Bool = false,
        onTablet: Bool = false
    ) {
        self.name = name
        self.page = page
        self.taps = taps
        self.changes = changes
        self.network = network
        self.isLoading = isLoading
        self.textSize = textSize
        self.showsStartup = showsStartup
        self.onTablet = onTablet
    }

    /// Données d'essai de l'application Android, lues à leur place.
    private static let fixtures = URL(filePath: #filePath)
        .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        .appending(path: "android/android/app/src/test/resources/fixtures.json")

    /// Environnement lu par `TestLaunch`.
    var environment: [String: String] {
        let answers = (showsStartup ? [:] : quietStartup).merging(changes) { $1 }
        let json = answers.map { "\"\($0.key)\":\($0.value)" }.joined(separator: ",")
        var environment = ["PANEL_FIXTURES": Self.fixtures.path(percentEncoded: false), "PANEL_CHANGES": "{\(json)}"]
        environment["PANEL_PAGE"] = page
        environment["PANEL_NETWORK"] = network?.rawValue
        // Tout sauf la session et les comptes reliés, sans lesquels aucune page ne s'ouvre.
        if isLoading { environment["PANEL_HELD"] = "/api/(?!auth/|announcements|app/|.*/status$)" }
        return environment
    }

    var arguments: [String] {
        let size = textSize.map { ["-UIPreferredContentSizeCategoryName", $0] } ?? []
        return ["-AppleLanguages", "(fr)", "-AppleLocale", "fr_FR"] + size
    }
}

private let session = "GET /api/auth/session"
private let signedOut = [session: #"{"authenticated":false,"csrfToken":"t"}"#]
private let large = "UICTContentSizeCategoryAccessibilityL"

private let quietStartup = [
    "GET /api/announcements": #"{"unread":[],"urgent":[]}"#,
    "GET /api/app/release": #"{"release":null,"unread":false}"#,
]

private func signedIn(_ more: String) -> [String: String] {
    let user = #""id":"u-admin","displayName":"Alex Martin","role":"admin",\#(more)"#
    return [session: #"{"authenticated":true,"csrfToken":"t","user":{\#(user)}}"#]
}

private func onboarding(_ step: String) -> [String: String] {
    signedIn(#""onboarding":{"status":"pending","step":"\#(step)","skipped":[]}"#)
}

private let unlinked = [
    "GET /api/ecoledirecte/status": #"{"linked":false}"#,
    "GET /api/pronote/status": #"{"linked":false}"#,
    "GET /api/google/status": #"{"enabled":true,"gmailEnabled":true,"linked":false,"features":{}}"#,
]

private let release = """
{"unread":false,"release":{"tag":"v1.2.0","version":"1.2.0","title":"L’application arrive sur iPhone et iPad",\
"notes":"## Nouveautés\\n\\n- **Interface native** sur iPhone et iPad.\\n- Agenda en vue jour, 3 jours et semaine.\\n\
- Cochez vos devoirs même hors ligne.","publishedAt":"2026-12-27T18:16:02.561Z","commits":[]}}
"""

let shots: [Shot] = [
    // Entrée
    Shot("connexion", changes: signedOut, onTablet: true),
    Shot("connexion-panel", nil, ["Compte Panel"], changes: signedOut),
    Shot("connexion-grande-police", changes: signedOut, textSize: large),
    Shot("confidentialite", changes: signedIn(#""privacyAccepted":false"#)),
    Shot("double-authentification", changes: signedIn(#""totpSetupRequired":true"#).merging([
        "GET /api/account": #"{"identities":[],"hasPassword":true,"totpEnabled":false}"#,
    ]) { $1 }),
    Shot("assistant-bienvenue", changes: onboarding("welcome"), onTablet: true),
    Shot("assistant-ecole", changes: onboarding("ed").merging(unlinked) { $1 }),
    Shot("assistant-google", changes: onboarding("google").merging(unlinked) { $1 }),
    Shot("assistant-preferences", changes: onboarding("preferences")),
    Shot("assistant-apercu", changes: onboarding("tour")),
    Shot("assistant-fin", changes: onboarding("done")),
    Shot("annonce", showsStartup: true),
    Shot("injoignable", network: Shot.Network.none),

    // Quotidien
    Shot("accueil", onTablet: true),
    Shot("accueil-grande-police", textSize: large),
    Shot("hors-ligne", network: .lost, onTablet: true),
    Shot("chargement-accueil", isLoading: true),
    Shot("tache", nil, ["Réserver la salle"]),
    Shot("planifier", nil, ["Réserver la salle", "Planifier"]),
    Shot("nouvelle-tache", nil, ["Nouvelle tâche"], onTablet: true),
    Shot("cahier", "/app/-/homeworks", onTablet: true),
    Shot("cahier-jour", "/app/-/homeworks", ["Par jour"]),
    Shot("cahier-grande-police", "/app/-/homeworks", textSize: large),
    Shot("cahier-vide", "/app/-/homeworks", changes: [
        "GET /api/tasks": #"{"tasks":[]}"#,
        "GET /api/ecoledirecte/homework": #"{"days":{},"complete":true}"#,
    ]),
    Shot("chargement-cahier", "/app/-/homeworks", isLoading: true),
    Shot("devoir", "/app/-/homeworks", ["Mathématiques"]),
    Shot("agenda", "/app/-/agenda", onTablet: true),
    Shot("agenda-semaine", "/app/-/agenda", ["Semaine"]),
    Shot("agenda-jour", "/app/-/agenda", ["Jour", "Période suivante"]),
    Shot("agenda-cours", "/app/-/agenda", ["Période suivante", "Mathématiques, Cours, 08:00 – 09:00, B12"]),
    Shot("chargement-agenda", "/app/-/agenda", isLoading: true),

    // Notes et messages
    Shot("notes", "/app/-/grades", onTablet: true),
    Shot("notes-grande-police", "/app/-/grades", textSize: large),
    Shot("notes-graphiques", "/app/-/grades", ["Graphiques"]),
    Shot("note", "/app/-/grades", ["Mathématiques"]),
    Shot("chargement-notes", "/app/-/grades", isLoading: true),
    Shot("messagerie", "/app/-/messaging", onTablet: true),
    Shot("message", "/app/-/messaging", ["Sortie au musée des sciences"], onTablet: true),
    Shot("message-ecrire", "/app/-/messaging", ["Sortie au musée des sciences", "Répondre"]),
    Shot("chargement-messagerie", "/app/-/messaging", isLoading: true),
    Shot("gmail", "/app/-/gmail"),
    Shot("gmail-conversation", "/app/-/gmail", ["Projet de SVT"], onTablet: true),

    // Plus et paramètres
    Shot("plus", "/app/-/more", onTablet: true),
    Shot("vie-scolaire", "/app/-/more", ["Vie scolaire"]),
    Shot("documents", "/app/-/more", ["Documents"]),
    Shot("nouveautes", "/app/-/more", ["Nouveautés"], changes: ["GET /api/app/release": release]),
    Shot("parametres", "/app/-/settings", onTablet: true),
    Shot("affichage", "/app/-/settings/affichage"),
    Shot("general", "/app/-/settings/general"),
    Shot("notifications", "/app/-/settings/notifications", changes: [
        "GET /api/push": #"{"settings":{"grades":true,"homework":true,"mails":true,"reminder":true},"apns":true}"#,
    ]),
    Shot("notifications-indisponibles", "/app/-/settings/notifications"),
    Shot("connexions", "/app/-/settings/connexions", onTablet: true),
    Shot("connexions-grande-police", "/app/-/settings/connexions", textSize: large),
    Shot("temps-libre", "/app/-/settings/temps-libre"),
    Shot("compte", "/app/-/settings/securite"),
    Shot("a-propos", "/app/-/settings/a-propos"),
]
