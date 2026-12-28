import SwiftUI

/// Information ou réglage suivi de son action.
struct ActionRow: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    let title: String
    let icon: String
    var color = Color.accentColor
    var text: String?
    var action: String?
    var isBusy = false
    var onAction: () -> Void = {}

    var body: some View {
        // En très grande taille de texte, le bouton passe sous le texte.
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8)) : AnyLayout(HStackLayout(spacing: 12))
        layout {
            HStack(spacing: 12) {
                IconBadge(icon, color: color)
                RowText(title, text: text, textLines: 6)
            }
            if let action {
                Button(action, action: onAction)
                    .buttonStyle(.bordered)
                    .buttonBorderShape(.capsule)
                    .controlSize(.small)
                    .disabled(isBusy)
                    .accessibilityLabel("\(action) : \(title)")
            }
        }
    }
}
