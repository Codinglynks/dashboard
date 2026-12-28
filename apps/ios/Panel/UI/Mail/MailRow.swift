import SwiftUI

/// Ligne d'une boîte : auteur, date, objet ; un point et du gras pour ce qui n'est pas lu.
struct MailRow: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    let author: String
    let subject: String
    let date: String
    let isUnread: Bool
    var isSelected = false
    var hasFiles = false
    var count = 1
    var badge: String?
    var isUrgent = false
    let onOpen: () -> Void

    var body: some View {
        Button(action: onOpen) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Image(systemName: "circle.fill")
                    .font(.caption2)
                    .foregroundStyle(.tint)
                    .opacity(isUnread ? 1 : 0)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 3) {
                    heading
                    Text(subject.ifBlank("(sans objet)"))
                        .font(.subheadline)
                        .fontWeight(isUnread ? .semibold : .regular)
                        .lineLimit(2)
                    if let badge { Tag(badge, color: isUrgent ? .red : .orange) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(.vertical, 4)
            .contentShape(.rect)
        }
        .foregroundStyle(.primary)
        .accessibilityValue(isUnread ? "Non lu" : "")
        .accessibilityAddTraits(isSelected ? .isSelected : [])
        .listRowBackground(isSelected ? Color.accentColor.opacity(0.15) : nil)
    }

    private var heading: some View {
        // En très grande taille de texte, la date passe sous l'auteur.
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 2))
            : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 6))
        return layout {
            Text(name)
                .fontWeight(isUnread ? .bold : .regular)
                .lineLimit(1)
                .frame(maxWidth: .infinity, alignment: .leading)
            HStack(spacing: 4) {
                if hasFiles { Image(systemName: "paperclip").accessibilityLabel("Pièce jointe") }
                Text(date)
            }
            .font(.subheadline)
            .foregroundStyle(.secondary)
            .fixedSize()
        }
    }

    private var name: String {
        if count > 1 { return "\(author) (\(count))" }
        return author.ifBlank("Expéditeur inconnu")
    }
}

/// Dossiers d'une boîte, dans la barre.
struct FolderMenu: View {
    let folders: [MailFolder]
    @Binding var selection: String

    var body: some View {
        Menu("Dossiers", systemImage: "folder") {
            Picker("Dossiers", selection: $selection) {
                ForEach(folders) { folder in
                    Label(folder.name, systemImage: folder.icon).tag(folder.id)
                }
            }
            .pickerStyle(.inline)
            .labelsHidden()
        }
    }
}

/// Liste seule sur iPhone ; liste et message côte à côte quand la largeur le permet.
struct MailPanes<Messages: View, Reader: View>: View {
    @Environment(\.horizontalSizeClass) private var sizeClass
    let hasSelection: Bool
    @ViewBuilder let messages: (_ isWide: Bool) -> Messages
    @ViewBuilder let reader: () -> Reader

    var body: some View {
        let isWide = sizeClass == .regular
        HStack(spacing: 0) {
            messages(isWide).frame(maxWidth: isWide ? 360 : .infinity)
            if isWide {
                Divider().ignoresSafeArea()
                pane.frame(maxWidth: .infinity, maxHeight: .infinity).background(Color(.systemGroupedBackground))
            }
        }
    }

    @ViewBuilder private var pane: some View {
        if hasSelection {
            reader()
        } else {
            MessageView(icon: "envelope", title: "Sélectionnez un message pour le lire ici")
        }
    }
}
