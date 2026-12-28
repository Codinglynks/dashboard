import SwiftUI

/// Couleur propre à une matière, la même partout, prise dans la palette du système.
func subjectColor(_ subject: String) -> Color {
    let palette: [Color] = [.red, .orange, .yellow, .green, .mint, .teal, .cyan, .blue, .indigo, .purple, .pink, .brown]
    let hash = normalizedSubject(subject).utf8.reduce(7) { ($0 * 31 + Int($1)) & 0xFFFF }
    return palette[hash % palette.count]
}

/// Ligne de liste : surtitre, titre et détail.
struct RowText: View {
    let title: String
    var overline: String?
    var text: String?
    var titleLines = 2
    var textLines = 3
    var textColor: Color?

    init(
        _ title: String, overline: String? = nil, text: String? = nil, titleLines: Int = 2, textLines: Int = 3,
        textColor: Color? = nil
    ) {
        self.title = title
        self.overline = overline
        self.text = text
        self.titleLines = titleLines
        self.textLines = textLines
        self.textColor = textColor
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            if let overline = overline?.nonBlank {
                Text(overline).font(.caption).foregroundStyle(.secondary).lineLimit(1)
            }
            Text(title).lineLimit(titleLines)
            if let text = text?.nonBlank {
                Text(text)
                    .font(.subheadline)
                    .foregroundStyle(textColor.map(AnyShapeStyle.init) ?? AnyShapeStyle(.secondary))
                    .lineLimit(textLines)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Icône blanche sur un carré de couleur, comme dans Réglages.
struct IconBadge: View {
    let icon: String
    var color = Color.accentColor

    @ScaledMetric(relativeTo: .body) private var size = 30

    init(_ icon: String, color: Color = .accentColor) {
        self.icon = icon
        self.color = color
    }

    var body: some View {
        Image(systemName: icon)
            .font(.system(size: size * 0.52, weight: .medium))
            .foregroundStyle(.white)
            .frame(width: size, height: size)
            .background(color.gradient, in: .rect(cornerRadius: size * 0.25))
            .accessibilityHidden(true)
    }
}

/// Étiquette courte : priorité, contrôle, heure…
struct Tag: View {
    let text: String
    var color = Color.secondary

    init(_ text: String, color: Color = .secondary) {
        self.text = text
        self.color = color
    }

    var body: some View {
        Text(text)
            .font(.caption.weight(.semibold))
            .lineLimit(1)
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .background(color.opacity(0.18), in: .capsule)
    }
}

/// Rond à cocher d'un devoir ou d'une tâche, comme dans Rappels.
struct CheckButton: View {
    let isDone: Bool
    let label: String
    var color = Color.accentColor
    let onChange: (Bool) -> Void

    var body: some View {
        Button {
            onChange(!isDone)
        } label: {
            Image(systemName: isDone ? "checkmark.circle.fill" : "circle")
                .font(.title2)
                .foregroundStyle(isDone ? AnyShapeStyle(color) : AnyShapeStyle(.tertiary))
                .contentTransition(.symbolEffect(.replace))
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(.rect)
        }
        .buttonStyle(.borderless)
        .sensoryFeedback(.success, trigger: isDone) { _, done in done }
        .accessibilityLabel(label)
        .accessibilityValue(isDone ? "Effectué" : "À faire")
        .accessibilityAddTraits(isDone ? .isSelected : [])
    }
}

/// Titre de section suivi d'une action.
struct SectionHeader: View {
    let title: String
    var action: String?
    var onAction: () -> Void = {}

    init(_ title: String, action: String? = nil, onAction: @escaping () -> Void = {}) {
        self.title = title
        self.action = action
        self.onAction = onAction
    }

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(title).accessibilityAddTraits(.isHeader)
            Spacer()
            if let action { Button(action, action: onAction).font(.subheadline) }
        }
    }
}
