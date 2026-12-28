import SwiftUI

/// Agenda : cours, agenda Google, tâches planifiées et créneaux libres, par jour, trois jours ou semaine.
struct AgendaView: View {
    var body: some View {
        GeometryReader { AgendaScreen(width: $0.size.width) }
    }
}

private enum AgendaSheet: Identifiable {
    case block(AgendaBlock)
    case suggestions
    case cancelled([Day])

    var id: String {
        switch self {
        case .block(let block): "block:\(block.id)"
        case .suggestions: "suggestions"
        case .cancelled: "cancelled"
        }
    }
}

private struct AgendaScreen: View {
    /// Ce qui change les données à lire.
    private struct Need: Equatable {
        let mondays: [Day]
        let layers: AgendaLayers
        let zone: TimeZone
    }

    @Environment(AppContainer.self) private var container
    @Environment(\.linked) private var linked
    @Environment(\.dynamicTypeSize) private var typeSize
    @ScaledMetric(relativeTo: .caption) private var hour: CGFloat = 60
    @ScaledMetric(relativeTo: .caption2) private var axis: CGFloat = 42
    let width: CGFloat

    @State private var model = AgendaModel()
    @State private var slide = PageSlide()
    @State private var page: Int? = AgendaPeriods.center
    /// Jour gardé à l'écran quand le nombre de jours change.
    @State private var focus: Day?
    @State private var isRefreshing = false
    @State private var sheet: AgendaSheet?
    /// Suite d'une feuille : une autre ne s'ouvre qu'une fois la première refermée.
    @State private var afterSheet: (() -> Void)?

    private var zone: TimeZone { container.planner.state.zone }
    private var today: Day { container.planner.state.today }

    /// Sans choix enregistré : la semaine sur tablette, trois jours sur téléphone ; moins si le texte est très grand.
    private var days: Int {
        let chosen = container.preferences.agendaDays
        if chosen > 0 { return chosen }
        let isWide = width >= 700
        if typeSize.isAccessibilitySize { return isWide ? 3 : 1 }
        return isWide ? 7 : 3
    }

    private var periods: AgendaPeriods { AgendaPeriods(days, today) }
    private var current: Int { page ?? AgendaPeriods.center }
    private var shown: [Day] { periods.of(current) }
    private var mondays: [Day] { mondaysOf(shown) }
    private var layers: AgendaLayers { AgendaLayers(linked, chosen: container.preferences.layers) }

    private var metrics: GridMetrics {
        let side = min(axis, 72)
        return GridMetrics(hour: min(hour, 110), axis: side, page: max(width - side, 1))
    }

    var body: some View {
        grid
            .safeAreaBar(edge: .top, spacing: 0) { header }
            .safeAreaInset(edge: .bottom, spacing: 0) { periodButtons }
            .navigationTitle(periodTitle(shown))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { buttons }
            .showsActivity(!isRefreshing && model.isReading(mondays))
            .task(id: Need(mondays: mondays, layers: layers, zone: zone)) {
                model.need(mondays, layers, zone, container)
            }
            .onChange(of: page) { focus = shown.contains(today) ? today : shown.first }
            .onChange(of: days) { _, days in show(days: days) }
            .onChange(of: container.connectivity.returns) { reload() }
            .sheet(item: $sheet, onDismiss: afterDismissal) { sheet in
                switch sheet {
                case .block(let block):
                    BlockSheet(block: block, onClose: { close($0) }, onChanged: { reload() })
                case .suggestions:
                    SuggestionsSheet { reload() }
                case .cancelled(let mondays):
                    CancelledCoursesSheet(model: model, mondays: mondays) { reload() }
                }
            }
    }

    // MARK: - Grille

    private var grid: some View {
        AgendaGrid(
            periods: periods, days: days, page: $page, model: model, layers: layers, metrics: metrics, slide: slide
        ) { sheet = .block($0) }
            // Au-delà, plus rien ne tiendrait dans une colonne ; la feuille d'un bloc suit la taille choisie.
            .dynamicTypeSize(...DynamicTypeSize.accessibility1)
            .refreshable {
                isRefreshing = true
                await model.refresh(mondays, layers, zone, container)
                isRefreshing = false
            }
    }

    private var header: some View {
        VStack(spacing: 6) {
            daysPicker
            AgendaNotices(model: model, mondays: mondays, layers: layers, onRetry: { reload() }) {
                sheet = .cancelled(mondays)
            }
            AgendaHeader(
                periods: periods, page: current, model: model, layers: layers, metrics: metrics, slide: slide
            ) { sheet = .block($0) }
        }
        .padding(.top, 8)
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
    }

    private var daysPicker: some View {
        Picker("Affichage", selection: Binding { days } set: { choose($0) }) {
            Text("Jour").tag(1)
            Text("3 jours").tag(3)
            Text("Semaine").tag(7)
        }
        .pickerStyle(.segmented)
        .labelsHidden()
        .frame(maxWidth: 420)
        .padding(.horizontal, 16)
    }

    // MARK: - Commandes

    @ToolbarContentBuilder private var buttons: some ToolbarContent {
        ToolbarItemGroup(placement: .topBarTrailing) {
            LayersMenu(layers: layers)
            if layers.canPlan {
                Button("Proposer des créneaux", systemImage: "sparkles") { sheet = .suggestions }
            }
        }
    }

    /// Elles flottent au-dessus de la grille, près du pouce.
    private var periodButtons: some View {
        GlassEffectContainer {
            HStack(spacing: 8) {
                Button("Période précédente", systemImage: "chevron.left") { show(current - 1) }
                    .labelStyle(.iconOnly)
                    .buttonBorderShape(.circle)
                Button("Aujourd’hui") { show(periods.pageOf(today)) }
                Button("Période suivante", systemImage: "chevron.right") { show(current + 1) }
                    .labelStyle(.iconOnly)
                    .buttonBorderShape(.circle)
            }
            .buttonStyle(.glass)
            .controlSize(.large)
        }
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
        .padding(.vertical, 8)
    }

    private func show(_ next: Int) {
        guard (0..<AgendaPeriods.count).contains(next) else { return }
        // Une période lointaine s'affiche d'un coup : les pages traversées ne sont pas lues.
        if abs(next - current) > 3 {
            page = next
        } else {
            withAnimation { page = next }
        }
    }

    private func choose(_ days: Int) {
        // La page d'abord : elle ne compte pas les mêmes jours.
        show(days: days)
        container.preferences.agendaDays = days
    }

    /// Garde le même jour à l'écran avec ce nombre de jours.
    private func show(days: Int) {
        slide.offset = nil
        page = AgendaPeriods(days, today).pageOf(focus ?? today)
    }

    private func reload() {
        model.reload(mondays, layers, zone, container)
        Task { await container.planner.syncRevisions(force: true) }
    }

    private func close(_ next: (() -> Void)?) {
        afterSheet = next
        sheet = nil
    }

    private func afterDismissal() {
        let next = afterSheet
        afterSheet = nil
        next?()
    }
}

/// Couches affichées, à cocher sans refermer le menu.
private struct LayersMenu: View {
    @Environment(AppContainer.self) private var container
    let layers: AgendaLayers

    var body: some View {
        Menu("Couches affichées", systemImage: "line.3.horizontal.decrease") {
            Section("Couches affichées") {
                ForEach(layers.available) { layer in
                    Toggle(layer.label, isOn: Binding { layers.shown.contains(layer) } set: { isOn in
                        container.preferences.setLayer(layer.id, shown: isOn)
                    })
                }
            }
        }
        .menuActionDismissBehavior(.disabled)
    }
}

// MARK: - Avertissements

private struct AgendaNotices: View {
    @Environment(AppContainer.self) private var container
    @Environment(Navigator.self) private var navigator
    @Environment(\.linked) private var linked
    let model: AgendaModel
    let mondays: [Day]
    let layers: AgendaLayers
    let onRetry: () -> Void
    let onCancelled: () -> Void

    var body: some View {
        let weeks = mondays.compactMap { model.week($0)?.data }
        let cancelled = model.cancelled(mondays).count
        VStack(spacing: 6) {
            if let error = weeks.firstNonNil(\.error) {
                Notice("Agenda : \(error)", tone: .error, action: "Réessayer", onAction: onRetry).noticeCard()
            }
            if linked.school.linked, layers.shown.contains(.courses) { courses(weeks) }
            if layers.shown.contains(.slot) { slots(weeks) }
            if cancelled > 0 {
                Notice(
                    cancelled > 1
                        ? "\(cancelled) cours annulés sont encore dans Google Agenda."
                        : "1 cours annulé est encore dans Google Agenda.",
                    tone: .info, icon: "calendar.badge.exclamationmark", action: "Voir", onAction: onCancelled
                ).noticeCard()
            }
        }
        .padding(.horizontal, 16)
    }

    @ViewBuilder private func courses(_ weeks: [WeekData]) -> some View {
        if linked.school.needsReauth {
            SchoolReconnect().noticeCard()
        } else if !layers.coursesReady {
            Notice(
                "Choisissez l’élève dans les paramètres pour afficher l’emploi du temps.",
                action: "Paramètres"
            ) { navigator.open(.settingsSection("connexions")) }
                .noticeCard()
        } else if let error = weeks.firstNonNil(\.coursesError) {
            Notice("Cours : \(error)", action: "Réessayer", onAction: onRetry).noticeCard()
        }
    }

    @ViewBuilder private func slots(_ weeks: [WeekData]) -> some View {
        if let issue = weeks.firstNonNil(\.slots?.coursesIssue) {
            Notice(coursesIssueText(issue, container.planner.state.zone), action: "Réessayer", onAction: onRetry)
                .noticeCard()
        } else if let error = weeks.firstNonNil(\.slotsError) {
            Notice("Créneaux libres : \(error)", action: "Réessayer", onAction: onRetry).noticeCard()
        }
    }
}

extension [WeekData] {
    fileprivate func firstNonNil<Value>(_ value: (WeekData) -> Value?) -> Value? {
        for week in self {
            if let found = value(week) { return found }
        }
        return nil
    }
}

extension View {
    /// Hors d'une liste, un avertissement a besoin de sa carte.
    fileprivate func noticeCard() -> some View {
        padding(.horizontal, 14)
            .padding(.vertical, 6)
            .frame(maxWidth: 640, alignment: .leading)
            .background(Color(.secondarySystemBackground), in: .rect(cornerRadius: 16))
    }
}
