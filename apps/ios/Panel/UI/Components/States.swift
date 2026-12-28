import SwiftUI

/// Page ou section vide, en erreur ou à configurer.
struct MessageView: View {
    let icon: String
    let title: String
    var text: String?
    var action: String?
    var onAction: () -> Void = {}

    var body: some View {
        ContentUnavailableView {
            Label(title, systemImage: icon)
        } description: {
            if let text { Text(text) }
        } actions: {
            if let action {
                Button(action, action: onAction).buttonStyle(.bordered).controlSize(.large)
            }
        }
        // Dans une liste : sur le fond de la page, pas dans une carte.
        .listRowBackground(Color.clear)
        .listRowSeparator(.hidden)
    }
}

struct ErrorView: View {
    let error: ApiError
    let onRetry: () async -> Void

    var body: some View {
        MessageView(
            icon: error.isOffline ? "wifi.slash" : "exclamationmark.triangle",
            title: error.isOffline ? "Vous êtes hors ligne" : "Chargement impossible",
            text: error.userMessage,
            action: "Réessayer"
        ) { Task { await onRetry() } }
    }
}

/// Contenu d'une lecture : la donnée déjà connue reste affichée pendant un nouvel essai.
struct LoaderContent<Value: Sendable, Content: View, Placeholder: View>: View {
    let loader: Loader<Value>
    @ViewBuilder let content: (Value) -> Content
    @ViewBuilder let placeholder: () -> Placeholder

    var body: some View {
        if let data = loader.data {
            content(data)
        } else if let error = loader.error {
            ErrorView(error: error) { await loader.reload() }
        } else {
            placeholder()
        }
    }
}

extension LoaderContent where Placeholder == SkeletonRows {
    init(_ loader: Loader<Value>, @ViewBuilder content: @escaping (Value) -> Content) {
        self.init(loader: loader, content: content) { SkeletonRows() }
    }
}

/// Lignes en attente, de la forme de celles qui arrivent.
struct SkeletonRows: View {
    var count = 6

    var body: some View {
        ForEach(0..<count, id: \.self) { index in
            VStack(alignment: .leading, spacing: 4) {
                Text(String(repeating: "m", count: 12 + index * 5 % 9))
                Text(String(repeating: "m", count: 20 + index * 7 % 12)).font(.subheadline)
            }
            .padding(.vertical, 4)
            .redacted(reason: .placeholder)
            .accessibilityHidden(index > 0)
            .accessibilityLabel("Chargement")
        }
    }
}

struct LoadingView: View {
    var body: some View {
        ProgressView().controlSize(.large).frame(maxWidth: .infinity, maxHeight: .infinity).accessibilityLabel("Chargement")
    }
}

enum Tone {
    case info, warning, error

    var color: Color {
        switch self {
        case .info: .accentColor
        case .warning: .orange
        case .error: .red
        }
    }

    var icon: String {
        switch self {
        case .info: "info.circle.fill"
        case .warning: "exclamationmark.triangle.fill"
        case .error: "exclamationmark.circle.fill"
        }
    }
}

/// Avertissement dans la page : une ligne de liste.
struct Notice: View {
    let text: String
    var title: String?
    var tone = Tone.warning
    var icon: String?
    var action: String?
    var onAction: () -> Void = {}

    init(
        _ text: String, title: String? = nil, tone: Tone = .warning, icon: String? = nil, action: String? = nil,
        onAction: @escaping () -> Void = {}
    ) {
        self.text = text
        self.title = title
        self.tone = tone
        self.icon = icon
        self.action = action
        self.onAction = onAction
    }

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Image(systemName: icon ?? tone.icon).foregroundStyle(tone.color).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 6) {
                if let title { Text(title).font(.headline) }
                Text(text).font(.subheadline)
                if let action {
                    Button(action, action: onAction).font(.subheadline.weight(.semibold)).buttonStyle(.borderless)
                }
            }
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .contain)
    }
}

/// Refus d'un formulaire, juste au-dessus de son bouton.
struct FormError: View {
    let message: String?

    init(_ message: String?) {
        self.message = message
    }

    var body: some View {
        if let message {
            Notice(message, tone: .error)
                .onAppear { AccessibilityNotification.Announcement(message).post() }
        }
    }
}

/// Bouton principal d'un formulaire ; l'attente y remplace le texte.
struct SubmitButton: View {
    let title: String
    var isBusy = false
    var role: ButtonRole?
    let action: () -> Void

    init(_ title: String, isBusy: Bool = false, role: ButtonRole? = nil, action: @escaping () -> Void) {
        self.title = title
        self.isBusy = isBusy
        self.role = role
        self.action = action
    }

    var body: some View {
        Button(role: role) {
            if !isBusy { action() }
        } label: {
            ZStack {
                Text(title).opacity(isBusy ? 0 : 1)
                if isBusy { ProgressView() }
            }
            .fontWeight(.semibold)
            .frame(maxWidth: .infinity)
        }
        .buttonStyle(.borderedProminent)
        .buttonBorderShape(.capsule)
        .controlSize(.large)
        .tint(role == .destructive ? .red : nil)
        .accessibilityLabel(isBusy ? "\(title), en cours" : title)
        // Pleine largeur, sans carte autour, dans un formulaire.
        .listRowInsets(EdgeInsets())
        .listRowBackground(Color.clear)
    }
}

/// Explication sous un réglage ou un formulaire.
struct Hint: View {
    let text: String

    init(_ text: String) {
        self.text = text
    }

    var body: some View {
        Text(text).font(.subheadline).foregroundStyle(.secondary).frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Section sans contenu : une ligne discrète.
struct EmptyRow: View {
    let text: String
    var icon = "checkmark"

    init(_ text: String, icon: String = "checkmark") {
        self.text = text
        self.icon = icon
    }

    var body: some View {
        Label(text, systemImage: icon).foregroundStyle(.secondary)
    }
}
