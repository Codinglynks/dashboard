import Foundation
import Observation

/// Objets partagés par toute l'application, créés à la main. Les tests fournissent leur propre transport.
@MainActor
@Observable
final class AppContainer {
    let preferences: Preferences
    let connectivity: Connectivity
    let api: PanelApi
    let outbox: Outbox
    let push: PushDevice
    let files = FileStore()
    let session: SessionRepository
    let integrations: IntegrationsRepository
    let school: SchoolRepository
    let planner: PlannerRepository

    /// `name` : préfixe du stockage, pour que les tests n'utilisent pas celui de l'application.
    init(
        origin: String,
        transport: any Transport = NetworkTransport(),
        name: String = "panel",
        defaults: UserDefaults = .standard,
        watchesNetwork: Bool = true
    ) {
        let keychain = Keychain(service: "\(name).session")
        let pushStore = PushStore(service: "\(name).push")
        // Le trousseau survit à la suppression de l'application : une nouvelle installation repart de zéro.
        if !defaults.bool(forKey: "installed") {
            keychain.removeAll()
            pushStore.clear()
            defaults.set(true, forKey: "installed")
        }
        let cookies = PanelCookies(keychain: keychain)
        let cache = ResponseCache(directory: .applicationSupportDirectory.appending(path: "\(name)-responses"))
        preferences = Preferences(defaults: defaults)
        connectivity = Connectivity(watchesNetwork: watchesNetwork)
        api = PanelApi(origin: origin, transport: transport, cookies: cookies, cache: cache, connectivity: connectivity)
        outbox = Outbox(defaults: defaults)
        push = PushDevice(api: api, defaults: defaults, store: pushStore)
        session = SessionRepository(
            api: api, cache: cache, cookies: cookies, outbox: outbox, preferences: preferences, push: push, files: files
        )
        integrations = IntegrationsRepository(api: api, preferences: preferences)
        school = SchoolRepository(api: api, integrations: integrations)
        planner = PlannerRepository(
            api: api, school: school, integrations: integrations, outbox: outbox, connectivity: connectivity
        )
        files.clear()
    }

    /// Adresse de Panel, choisie à la construction (Config/*.xcconfig).
    static var origin: String { Bundle.main.object(forInfoDictionaryKey: "PanelOrigin") as? String ?? "" }
}
