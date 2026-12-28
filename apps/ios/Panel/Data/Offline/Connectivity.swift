import Foundation
import Network
import Observation

struct OfflineState: Equatable, Sendable {
    var offline = false
    /// Millisecondes depuis 1970.
    var savedAt: Int?
}

/// Panel est-il joignable ? L'état suit les réponses du serveur ; iOS signale seulement le retour d'un réseau.
@MainActor
@Observable
final class Connectivity {
    private(set) var state = OfflineState()

    /// Change à chaque retour du réseau.
    private(set) var returns = 0

    @ObservationIgnored private(set) var hasNetwork = true
    /// Panel répond de nouveau : ce qui a été coché hors ligne part.
    @ObservationIgnored var onBackOnline: () -> Void = {}
    @ObservationIgnored private let monitor = NWPathMonitor()

    init(watchesNetwork: Bool = true) {
        guard watchesNetwork else { return }
        monitor.pathUpdateHandler = { [weak self] path in
            let connected = path.status == .satisfied
            Task { @MainActor in self?.networkChanged(connected) }
        }
        monitor.start(queue: DispatchQueue(label: "app.panel.network"))
    }

    private func networkChanged(_ connected: Bool) {
        let before = hasNetwork
        hasNetwork = connected
        if !connected {
            report(offline: true)
        } else if !before {
            returns += 1
        }
    }

    func report(offline: Bool, savedAt: Int? = nil) {
        let wasOffline = state.offline
        let next = offline ? OfflineState(offline: true, savedAt: savedAt ?? state.savedAt) : OfflineState()
        if next != state { state = next }
        if wasOffline, !offline { onBackOnline() }
    }
}
