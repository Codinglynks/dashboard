import SwiftUI

/// Message bref en haut de l'écran, comme ceux du système ; VoiceOver l'annonce.
@MainActor
@Observable
final class Notifier {
    struct Message: Equatable, Identifiable {
        let id = UUID()
        let text: String
        let icon: String?
    }

    private(set) var message: Message?
    /// Actions sans formulaire en cours : la barre du haut montre qu'elles se poursuivent.
    private(set) var pending = 0

    @ObservationIgnored private var hiding: Task<Void, Never>?

    func show(_ text: String, icon: String? = nil) {
        let next = Message(text: text, icon: icon)
        withAnimation(.snappy) { message = next }
        AccessibilityNotification.Announcement(text).post()
        hiding?.cancel()
        hiding = Task {
            try? await Task.sleep(for: .seconds(text.count > 60 ? 6 : 3.5))
            if !Task.isCancelled { hide() }
        }
    }

    func hide() {
        withAnimation(.snappy) { message = nil }
    }

    /// Action sans formulaire : son erreur s'affiche en haut de l'écran.
    func run(_ block: @escaping () async throws -> Void) {
        Task {
            pending += 1
            defer { pending -= 1 }
            do {
                try await block()
            } catch is CancellationError {
                // Fermé en cours de route : rien à dire.
            } catch {
                show(error.userMessage, icon: "exclamationmark.circle.fill")
            }
        }
    }
}

extension View {
    /// Affiche les messages brefs au-dessus de cette page ; à poser à la racine et sur chaque feuille.
    func showsMessages() -> some View { modifier(MessageOverlay()) }
}

private struct MessageOverlay: ViewModifier {
    @Environment(Notifier.self) private var notifier

    func body(content: Content) -> some View {
        content.overlay(alignment: .top) {
            if let message = notifier.message {
                Button(action: notifier.hide) {
                    Label {
                        Text(message.text).foregroundStyle(.primary)
                    } icon: {
                        if let icon = message.icon { Image(systemName: icon).foregroundStyle(.tint) }
                    }
                    .font(.subheadline.weight(.medium))
                    .multilineTextAlignment(.leading)
                    .padding(.horizontal, 20)
                    .padding(.vertical, 14)
                }
                .buttonStyle(.plain)
                .glassEffect(.regular.interactive(), in: .rect(cornerRadius: 26))
                .padding(.horizontal, 16)
                .padding(.top, 4)
                .transition(.move(edge: .top).combined(with: .opacity))
                .accessibilityHint("Masquer ce message")
            }
        }
    }
}
