import SwiftUI

/// Contenu d'une séance, dans la page du jour ou la feuille d'un cours.
struct LessonRow: View {
    @Environment(Navigator.self) private var navigator
    let item: HomeworkItem

    init(_ item: HomeworkItem) {
        self.item = item
    }

    private var summary: String {
        plainText(item.sessionContent).ifBlank("\(item.sessionFiles.count) document(s)")
    }

    var body: some View {
        Button {
            navigator.open(.homework(item.date, item.id))
        } label: {
            HStack(spacing: 12) {
                IconBadge("doc.text", color: subjectColor(item.subject))
                RowText(subjectTitle(item.subject), text: summary)
                Image(systemName: "chevron.right")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(.tertiary)
                    .accessibilityHidden(true)
            }
            .contentShape(.rect)
        }
        .foregroundStyle(.primary)
    }
}
