import Foundation
import Observation

enum ThemeMode: String, CaseIterable, Sendable {
    case auto, light, dark

    var label: String {
        switch self {
        case .auto: "Automatique"
        case .light: "Clair"
        case .dark: "Sombre"
        }
    }
}

/// Réglages propres à l'appareil.
@MainActor
@Observable
final class Preferences {
    @ObservationIgnored let defaults: UserDefaults

    var theme: ThemeMode {
        didSet { defaults.set(theme.rawValue, forKey: "theme") }
    }

    /// Barème d'affichage des notes : 20, ou celui de chaque note.
    var uniformScale: Bool {
        didSet { defaults.set(uniformScale, forKey: "uniformScale") }
    }

    /// Matières retirées du calcul des moyennes (`période:matière`).
    private(set) var excludedSubjects: Set<String>

    /// Couches de l'agenda choisies ; absente : valeur d'office.
    private(set) var layers: [String: Bool]

    /// Nombre de jours affichés par l'agenda : 1, 3 ou 7 ; 0 tant qu'il n'a pas été choisi.
    var agendaDays: Int {
        didSet { defaults.set(agendaDays, forKey: "agendaDays") }
    }

    init(defaults: UserDefaults) {
        self.defaults = defaults
        theme = defaults.string(forKey: "theme").flatMap(ThemeMode.init) ?? .auto
        uniformScale = defaults.bool(forKey: "uniformScale")
        excludedSubjects = Set(defaults.stringArray(forKey: "excluded") ?? [])
        layers = defaults.dictionary(forKey: "layers") as? [String: Bool] ?? [:]
        agendaDays = defaults.integer(forKey: "agendaDays")
    }

    func toggleExcluded(_ key: String) {
        if excludedSubjects.remove(key) == nil { excludedSubjects.insert(key) }
        defaults.set(excludedSubjects.sorted(), forKey: "excluded")
    }

    func setLayer(_ id: String, shown: Bool) {
        layers[id] = shown
        defaults.set(layers, forKey: "layers")
    }

    func lastWarmup(_ user: String) -> Int? { defaults.object(forKey: "warmup:\(user)") as? Int }

    func setLastWarmup(_ user: String, _ at: Int) { defaults.set(at, forKey: "warmup:\(user)") }

    /// Dernière école affichée, quand son statut est illisible (hors ligne).
    func lastSchool(_ user: String) -> School? { defaults.string(forKey: "school:\(user)").map(School.of) }

    func setLastSchool(_ user: String, _ school: School) { defaults.set(school.id, forKey: "school:\(user)") }

    /// Compte dont les données sont enregistrées sur l'appareil.
    var lastUser: String? {
        get { defaults.string(forKey: "lastUser") }
        set { defaults.set(newValue, forKey: "lastUser") }
    }
}
