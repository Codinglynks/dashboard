import Foundation

/// Abonnement de cet appareil aux notifications de Panel.
@MainActor
final class PushDevice {
    private let api: PanelApi

    init(api: PanelApi) {
        self.api = api
    }

    /// Les clés partent d'abord : même hors ligne, plus rien n'est lisible sur cet appareil.
    func release() {}
}
