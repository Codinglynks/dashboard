import SwiftUI

/// Contenu d'une feuille : barre avec titre et bouton de fermeture, puis liste ou formulaire.
struct SheetPage<Content: View>: View {
    let title: String
    var subtitle: String?
    var canClose = true
    @ViewBuilder let content: () -> Content

    @Environment(\.dismiss) private var dismiss

    init(_ title: String, subtitle: String? = nil, canClose: Bool = true, @ViewBuilder content: @escaping () -> Content) {
        self.title = title
        self.subtitle = subtitle
        self.canClose = canClose
        self.content = content
    }

    var body: some View {
        NavigationStack {
            content()
                .navigationTitle(title)
                .navigationSubtitle(subtitle ?? "")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    if canClose {
                        ToolbarItem(placement: .cancellationAction) {
                            Button("Fermer", systemImage: "xmark", role: .close) { dismiss() }
                        }
                    }
                }
                .scrollDismissesKeyboard(.interactively)
        }
        .showsMessages()
        .opensLinks()
    }
}

extension View {
    /// Montre dans la barre qu'une lecture ou une action sans formulaire se poursuit.
    func showsActivity(_ isBusy: Bool = false) -> some View { modifier(ActivityModifier(isBusy: isBusy)) }
}

private struct ActivityModifier: ViewModifier {
    @Environment(Notifier.self) private var notifier
    let isBusy: Bool

    func body(content: Content) -> some View {
        content.toolbar {
            if isBusy || notifier.pending > 0 {
                ToolbarItem(placement: .topBarTrailing) { ProgressView().accessibilityLabel("Chargement") }
                    .sharedBackgroundVisibility(.hidden)
            }
        }
    }
}
