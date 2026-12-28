import SwiftUI

/// Mesures communes aux jours, aux heures et aux colonnes.
struct GridMetrics: Equatable {
    /// Hauteur d'une heure.
    let hour: CGFloat
    /// Largeur des heures, à gauche.
    let axis: CGFloat
    /// Largeur d'une page de jours.
    let page: CGFloat

    var height: CGFloat { hour * 24 }

    func y(_ minutes: Int) -> CGFloat { hour * CGFloat(minutes) / 60 }
}

/// Défilement horizontal des pages : l'en-tête des jours le suit au doigt.
@MainActor
@Observable
final class PageSlide {
    /// Nil : la page choisie, immobile.
    var offset: CGFloat?
}

func blockColor(_ block: AgendaBlock) -> Color {
    if block.isCancelled { return .red }
    switch block.kind {
    case .course: return subjectColor(block.title)
    case .event: return .blue
    case .task, .slot: return .accentColor
    case .travel: return .gray
    }
}

// MARK: - En-tête

/// Jours et évènements de la journée entière, au-dessus de la grille.
struct AgendaHeader: View {
    let periods: AgendaPeriods
    let page: Int
    let model: AgendaModel
    let layers: AgendaLayers
    let metrics: GridMetrics
    let slide: PageSlide
    let onSelect: (AgendaBlock) -> Void

    var body: some View {
        let position = (slide.offset ?? CGFloat(page) * metrics.page) / max(metrics.page, 1)
        ZStack(alignment: .topLeading) {
            ForEach(visiblePages(position), id: \.self) { index in
                PageHeader(days: periods.of(index), model: model, layers: layers, onSelect: onSelect)
                    .frame(width: metrics.page)
                    .offset(x: (CGFloat(index) - position) * metrics.page)
            }
        }
        .frame(width: metrics.page, alignment: .topLeading)
        .clipped()
        .padding(.leading, metrics.axis)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func visiblePages(_ position: CGFloat) -> [Int] {
        let first = Int((position + 0.001).rounded(.down))
        let isMoving = position - CGFloat(first) > 0.002
        return (isMoving ? [first, first + 1] : [first]).filter { (0..<AgendaPeriods.count).contains($0) }
    }
}

private struct PageHeader: View {
    @Environment(AppContainer.self) private var container
    let days: [Day]
    let model: AgendaModel
    let layers: AgendaLayers
    let onSelect: (AgendaBlock) -> Void

    var body: some View {
        let planner = container.planner.state
        HStack(alignment: .top, spacing: 0) {
            ForEach(model.page(days, layers, planner.tasks ?? [], planner.zone)) { day in
                VStack(spacing: 2) {
                    DayTitle(day: day.day, isToday: day.day == planner.today)
                    AllDayBlocks(blocks: day.allDay, onSelect: onSelect)
                }
                .frame(maxWidth: .infinity)
            }
        }
        .padding(.bottom, 4)
    }
}

private struct DayTitle: View {
    let day: Day
    let isToday: Bool

    @ScaledMetric(relativeTo: .body) private var size: CGFloat = 32

    var body: some View {
        VStack(spacing: 0) {
            Text(weekdayLabel(day))
                .font(.caption)
                .foregroundStyle(isToday ? AnyShapeStyle(.tint) : AnyShapeStyle(.secondary))
            Text("\(day.day)")
                .font(.body.weight(isToday ? .semibold : .regular))
                .foregroundStyle(isToday ? AnyShapeStyle(.white) : AnyShapeStyle(.primary))
                .frame(minWidth: size, minHeight: size)
                .background {
                    if isToday { Circle().fill(.tint) }
                }
        }
        .lineLimit(1)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(fmtDayLong(day) + (isToday ? ", aujourd’hui" : ""))
        .accessibilityAddTraits(.isHeader)
    }
}

private struct AllDayBlocks: View {
    /// Au-delà, les autres sont dans un menu.
    private static let limit = 2

    let blocks: [AgendaBlock]
    let onSelect: (AgendaBlock) -> Void

    var body: some View {
        let shown = blocks.count > Self.limit + 1 ? Array(blocks.prefix(Self.limit)) : blocks
        let others = Array(blocks.dropFirst(shown.count))
        VStack(spacing: 2) {
            ForEach(shown) { block in
                Button { onSelect(block) } label: { chip(block.name, blockColor(block)) }
                    .buttonStyle(.plain)
                    .accessibilityLabel(block.spoken)
            }
            if !others.isEmpty {
                Menu {
                    ForEach(others) { block in
                        Button(block.name) { onSelect(block) }
                    }
                } label: {
                    chip("+\(others.count)", .gray)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("\(others.count) autres événements")
            }
        }
        .padding(.horizontal, 2)
    }

    private func chip(_ text: String, _ color: Color) -> some View {
        Text(text)
            .font(.caption2.weight(.medium))
            .lineLimit(1)
            .padding(.horizontal, 6)
            .padding(.vertical, 4)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(color.opacity(0.2), in: .rect(cornerRadius: 5))
            .contentShape(.rect)
    }
}

// MARK: - Grille

/// Heures à gauche, pages de jours à droite : elles défilent ensemble de haut en bas, les pages se balaient seules.
struct AgendaGrid: View {
    private static let opening = "opening"

    let periods: AgendaPeriods
    /// Nombre de jours d'une page.
    let days: Int
    @Binding var page: Int?
    let model: AgendaModel
    let layers: AgendaLayers
    let metrics: GridMetrics
    let slide: PageSlide
    let onSelect: (AgendaBlock) -> Void

    @State private var isOpen = false

    var body: some View {
        ScrollViewReader { reader in
            ScrollView {
                HStack(alignment: .top, spacing: 0) {
                    HourAxis(metrics: metrics)
                    pages.id(days)
                }
                .background(alignment: .top) { openingMark }
            }
            .scrollEdgeEffectStyle(.hard, for: .top)
            .onAppear {
                guard !isOpen else { return }
                isOpen = true
                reader.scrollTo(Self.opening, anchor: .top)
            }
        }
    }

    /// L'agenda s'ouvre un peu avant le début des cours.
    private var openingMark: some View {
        VStack(spacing: 0) {
            Color.clear.frame(width: 1, height: metrics.y(7 * 60 + 36))
            Color.clear.frame(width: 1, height: 1).id(Self.opening)
        }
        .accessibilityHidden(true)
    }

    private var pages: some View {
        ScrollView(.horizontal) {
            LazyHStack(spacing: 0) {
                ForEach(0..<AgendaPeriods.count, id: \.self) { index in
                    AgendaPage(
                        days: periods.of(index), model: model, layers: layers, metrics: metrics, onSelect: onSelect
                    )
                    .frame(width: metrics.page, height: metrics.height)
                }
            }
            .scrollTargetLayout()
        }
        .scrollTargetBehavior(.viewAligned(limitBehavior: .always))
        .scrollPosition(id: $page)
        .scrollIndicators(.hidden)
        .onScrollGeometryChange(for: CGFloat.self) { geometry in
            geometry.contentOffset.x + geometry.contentInsets.leading
        } action: { _, offset in
            slide.offset = offset
        }
        .frame(width: metrics.page, height: metrics.height)
        .background { HourLines(hour: metrics.hour).stroke(Color(.separator), lineWidth: 0.5) }
    }
}

private struct HourAxis: View {
    let metrics: GridMetrics

    var body: some View {
        ZStack(alignment: .topTrailing) {
            ForEach(1..<24, id: \.self) { hour in
                Text("\(hour) h")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                    .fixedSize()
                    // Centrée sur la ligne de son heure.
                    .frame(height: 0)
                    .offset(y: metrics.y(hour * 60))
            }
        }
        .padding(.trailing, 6)
        .frame(width: metrics.axis, height: metrics.height, alignment: .topTrailing)
        .accessibilityHidden(true)
    }
}

private struct HourLines: Shape {
    let hour: CGFloat

    func path(in rect: CGRect) -> Path {
        var path = Path()
        for index in 1..<24 {
            let y = rect.minY + hour * CGFloat(index)
            path.move(to: CGPoint(x: rect.minX, y: y))
            path.addLine(to: CGPoint(x: rect.maxX, y: y))
        }
        return path
    }
}

private struct AgendaPage: View {
    @Environment(AppContainer.self) private var container
    let days: [Day]
    let model: AgendaModel
    let layers: AgendaLayers
    let metrics: GridMetrics
    let onSelect: (AgendaBlock) -> Void

    var body: some View {
        let planner = container.planner.state
        let columns = model.page(days, layers, planner.tasks ?? [], planner.zone)
        let isAwaited = columns.allSatisfy(\.isEmpty) && model.isAwaited(mondaysOf(days))
        HStack(spacing: 0) {
            ForEach(columns) { column in
                DayColumn(
                    column: column,
                    isAwaited: isAwaited,
                    today: planner.today,
                    zone: planner.zone,
                    width: metrics.page / CGFloat(max(columns.count, 1)),
                    isDense: columns.count > 1,
                    metrics: metrics,
                    onSelect: onSelect
                )
            }
        }
        .animation(.default, value: isAwaited)
    }
}

private struct DayColumn: View {
    let column: AgendaDay
    /// Première lecture : des silhouettes de cours tiennent la place.
    let isAwaited: Bool
    let today: Day
    let zone: TimeZone
    let width: CGFloat
    let isDense: Bool
    let metrics: GridMetrics
    let onSelect: (AgendaBlock) -> Void

    var body: some View {
        ZStack(alignment: .topLeading) {
            if isAwaited, !column.day.isWeekend { WaitingDay(day: column.day, metrics: metrics).transition(.opacity) }
            ForEach(column.blocks) { block($0) }
            if column.day == today { NowLine(zone: zone, metrics: metrics) }
        }
        .frame(width: width, height: metrics.height, alignment: .topLeading)
        .overlay(alignment: .leading) { Rectangle().fill(Color(.separator)).frame(width: 0.5) }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(fmtDayLong(column.day))
    }

    private func block(_ placed: PlacedBlock) -> some View {
        let lane = (width - 3) / CGFloat(placed.lane.count)
        let duration = placed.span.end - placed.span.start
        return BlockView(
            block: placed.block,
            isCompact: isDense && lane < 72,
            isNarrow: lane < 160,
            isShort: duration < 40
        ) { onSelect(placed.block) }
            .frame(width: max(lane - 1, 1), height: max(metrics.y(duration) - 2, 1))
            .offset(x: 2 + lane * CGFloat(placed.lane.index), y: metrics.y(placed.span.start) + 1)
            .transition(.opacity)
    }
}

/// Matinée et après-midi vraisemblables, qui changent d'un jour à l'autre.
private struct WaitingDay: View {
    private static let likely: [[DaySpan]] = [
        [DaySpan(start: 480, end: 600), DaySpan(start: 615, end: 735), DaySpan(start: 810, end: 930)],
        [DaySpan(start: 480, end: 540), DaySpan(start: 555, end: 720), DaySpan(start: 840, end: 960)],
        [
            DaySpan(start: 540, end: 660), DaySpan(start: 675, end: 735), DaySpan(start: 810, end: 870),
            DaySpan(start: 885, end: 1005),
        ],
    ]

    let day: Day
    let metrics: GridMetrics

    var body: some View {
        ZStack(alignment: .top) {
            ForEach(Self.likely[(day.weekday - 1) % Self.likely.count], id: \.self) { course in
                RoundedRectangle(cornerRadius: 6)
                    .fill(.quaternary)
                    .frame(height: metrics.y(course.end - course.start) - 2)
                    .offset(y: metrics.y(course.start) + 1)
            }
        }
        .padding(.horizontal, 2)
        .accessibilityHidden(true)
    }
}

private struct NowLine: View {
    let zone: TimeZone
    let metrics: GridMetrics

    var body: some View {
        TimelineView(.periodic(from: .now, by: 30)) { _ in
            HStack(spacing: 0) {
                Circle().frame(width: 10, height: 10)
                Rectangle().frame(height: 2)
            }
            .offset(y: metrics.y(PanelClock.now().time(in: zone).minutes) - 5)
        }
        .foregroundStyle(.red)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

// MARK: - Bloc

private struct BlockView: View {
    let block: AgendaBlock
    /// Colonne très étroite : la semaine sur un téléphone.
    let isCompact: Bool
    let isNarrow: Bool
    let isShort: Bool
    let onSelect: () -> Void

    private var isSlot: Bool { block.kind == .slot }

    private var details: String {
        let place = block.room ?? block.event?.location
        return [block.state, place, isNarrow ? nil : block.hours].compactMap(\.self)
            .joined(separator: isCompact ? "\n" : " · ")
    }

    private var titleFont: Font {
        if isCompact { return .caption2.weight(.semibold) }
        return isNarrow ? .caption.weight(.semibold) : .subheadline.weight(.semibold)
    }

    private var titleLines: Int {
        if isShort { return 1 }
        return isCompact ? 3 : 2
    }

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: isShort ? 4 : 6)
        Button(action: onSelect) {
            content
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                .background { surface(shape) }
                .clipShape(shape)
                .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(block.spoken)
    }

    private var content: some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(block.name).font(titleFont).strikethrough(block.isCancelled).lineLimit(titleLines)
            if !isShort, !details.isEmpty {
                Text(details).font(.caption2).foregroundStyle(.secondary).lineLimit(3)
            }
        }
        .multilineTextAlignment(.leading)
        .padding(.leading, isCompact ? 5 : 9)
        .padding(.trailing, isCompact ? 1 : 4)
        .padding(.vertical, isShort ? 1 : 4)
    }

    @ViewBuilder private func surface(_ shape: RoundedRectangle) -> some View {
        let color = blockColor(block)
        if isSlot {
            shape.fill(color.opacity(0.06))
            shape.strokeBorder(color, style: StrokeStyle(lineWidth: 1, dash: [4, 3]))
        } else {
            // Opaque : les lignes des heures ne traversent pas le texte.
            shape.fill(Color(.systemBackground))
            shape.fill(color.opacity(0.22))
            Rectangle().fill(color).frame(width: isCompact ? 2 : 3).frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}
