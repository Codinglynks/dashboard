import SwiftUI

extension View {
    /// Hors ligne, un rappel reste au-dessus de la barre d'onglets.
    func showsOffline() -> some View { modifier(OfflineModifier()) }
}

private struct OfflineModifier: ViewModifier {
    @Environment(AppContainer.self) private var container

    func body(content: Content) -> some View {
        let isOffline = container.connectivity.state.offline
        if #available(iOS 26.1, *) {
            content.tabViewBottomAccessory(isEnabled: isOffline) { OfflineBar() }
        } else {
            VStack(spacing: 0) {
                content
                if isOffline { OfflineBar().padding(8).background(.bar) }
            }
        }
    }
}

/// Données de l'appareil affichées : depuis quand, et ce qui attend d'être envoyé.
private struct OfflineBar: View {
    @Environment(AppContainer.self) private var container

    private var text: String {
        let savedAt = container.connectivity.state.savedAt
        let count = container.outbox.pending.count
        return [
            "Hors ligne",
            savedAt.map { "données du \(fmtDateTime(Date(millis: $0).iso, container.planner.state.zone))" },
            count > 0 ? "\(count) modification\(count > 1 ? "s" : "") en attente d’envoi" : nil,
        ].compactMap(\.self).joined(separator: " · ")
    }

    var body: some View {
        Label(text, systemImage: "wifi.slash")
            .font(.footnote.weight(.medium))
            .lineLimit(2)
            .minimumScaleFactor(0.8)
            .padding(.horizontal, 16)
            .frame(maxWidth: .infinity)
            .accessibilityElement(children: .combine)
    }
}
