import SwiftUI

/// Page d'authentification ou étape obligatoire : logo, titre, puis formulaire.
struct AuthPage<Content: View>: View {
    let title: String
    var text: String?
    @ViewBuilder let content: () -> Content

    init(_ title: String, text: String? = nil, @ViewBuilder content: @escaping () -> Content) {
        self.title = title
        self.text = text
        self.content = content
    }

    var body: some View {
        Form {
            Section {
                VStack(spacing: 12) {
                    PanelLogo()
                    Text(title).font(.largeTitle.bold()).accessibilityAddTraits(.isHeader)
                    if let text { Text(text).foregroundStyle(.secondary) }
                }
                .multilineTextAlignment(.center)
                .frame(maxWidth: .infinity)
            }
            .listRowBackground(Color.clear)
            content()
        }
        .scrollDismissesKeyboard(.interactively)
        .frame(maxWidth: 600)
        .frame(maxWidth: .infinity)
        .background(Color(.systemGroupedBackground))
    }
}

/// Logo de Panel, dessiné comme son icône.
struct PanelLogo: View {
    @ScaledMetric(relativeTo: .largeTitle) private var size = 84

    var body: some View {
        Canvas { context, canvas in
            context.scaleBy(x: canvas.width / 64, y: canvas.height / 64)
            for (y, width) in [(16.5, 32.0), (28.5, 22.0), (40.5, 12.0)] {
                let line = CGRect(x: 16, y: y, width: width, height: 7)
                context.fill(Path(roundedRect: line, cornerRadius: 3.5), with: .color(.white))
            }
            context.fill(Path(ellipseIn: CGRect(x: 37.5, y: 38.5, width: 11, height: 11)), with: .color(.white.opacity(0.6)))
        }
        .background(Color.accentColor.gradient)
        .frame(width: size, height: size)
        .clipShape(.rect(cornerRadius: size * 0.225, style: .continuous))
        .accessibilityHidden(true)
    }
}

/// Texte suivi du lien vers la politique de confidentialité.
struct PrivacyText: View {
    @Environment(AppContainer.self) private var container
    let before: String
    var after = ""

    private var text: AttributedString {
        var link = AttributedString("politique de confidentialité")
        link.link = container.privacyURL
        return AttributedString(before) + link + AttributedString(after)
    }

    var body: some View {
        Text(text)
    }
}

struct PrivacyToggle: View {
    @Binding var isOn: Bool

    var body: some View {
        Toggle(isOn: $isOn) { PrivacyText(before: "J’ai lu et j’accepte la ") }
    }
}

struct LogoutButton: View {
    @Environment(AppContainer.self) private var container
    @Environment(Notifier.self) private var notifier

    var body: some View {
        Button("Se déconnecter") { notifier.run { try await container.session.logout() } }
    }
}
