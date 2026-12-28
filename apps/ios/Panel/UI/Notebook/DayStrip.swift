import SwiftUI

/// Jours atteignables de part et d'autre d'aujourd'hui dans la vue par jour.
let notebookRange = 180

/// Bande de jours : le jour affiché, et un point sous ceux où il reste à faire.
struct DayStrip: View {
    let today: Day
    /// Jour affiché, compté depuis aujourd'hui.
    let selected: Int
    let notebook: Notebook
    let onSelect: (Int) -> Void

    @State private var center: Int?

    init(today: Day, selected: Int, notebook: Notebook, onSelect: @escaping (Int) -> Void) {
        self.today = today
        self.selected = selected
        self.notebook = notebook
        self.onSelect = onSelect
        _center = State(initialValue: selected)
    }

    var body: some View {
        ScrollView(.horizontal) {
            LazyHStack(spacing: 2) {
                ForEach(-notebookRange...notebookRange, id: \.self) { offset in
                    let day = today + offset
                    DayChip(
                        day: day,
                        isToday: offset == 0,
                        isSelected: offset == selected,
                        waiting: (notebook[day] ?? []).count(where: \.isToDo)
                    ) { onSelect(offset) }
                }
            }
            .scrollTargetLayout()
        }
        .scrollPosition(id: $center, anchor: .center)
        .scrollIndicators(.hidden)
        .fixedSize(horizontal: false, vertical: true)
        // Comme les autres barres, elle garde une taille raisonnable ; un appui long montre le jour en grand.
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        .onChange(of: selected) { _, offset in
            withAnimation { center = offset }
        }
    }
}

private struct DayChip: View {
    let day: Day
    let isToday: Bool
    let isSelected: Bool
    let waiting: Int
    let onSelect: () -> Void

    @ScaledMetric(relativeTo: .body) private var size: CGFloat = 36

    private var label: String { fmtDayLong(day) + (waiting > 0 ? ", \(waiting) à faire" : "") }

    private var numberStyle: AnyShapeStyle {
        if isSelected { return AnyShapeStyle(.white) }
        return isToday ? AnyShapeStyle(.tint) : AnyShapeStyle(.primary)
    }

    var body: some View {
        Button(action: onSelect) {
            VStack(spacing: 2) {
                Text(weekdayLabel(day)).font(.caption2).foregroundStyle(.secondary)
                Text("\(day.day)")
                    .font(.body.weight(isSelected || isToday ? .semibold : .regular))
                    .foregroundStyle(numberStyle)
                    .frame(width: size, height: size)
                    .background {
                        if isSelected { Circle().fill(.tint) }
                    }
                Circle()
                    .fill(waiting > 0 ? AnyShapeStyle(.orange) : AnyShapeStyle(.clear))
                    .frame(width: 5, height: 5)
            }
            .padding(.vertical, 4)
            .frame(minWidth: size + 12)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
        .accessibilityShowsLargeContentViewer { Text(fmtDayLong(day)) }
    }
}
