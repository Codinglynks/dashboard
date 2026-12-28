import SwiftUI

private let unplannedReasons = [
    "too_long": "trop longue pour les créneaux disponibles",
    "no_slot": "aucun créneau libre",
    "no_slot_before_due": "aucun créneau avant l’échéance",
]

/// Créneaux proposés sur sept jours pour les tâches qui ont une durée estimée, à accepter une par une.
struct SuggestionsSheet: View {
    @Environment(AppContainer.self) private var container
    @State private var loader = Loader<Suggestions>()
    @State private var action = FormAction()
    let onScheduled: () -> Void

    init(onScheduled: @escaping () -> Void) {
        self.onScheduled = onScheduled
    }

    var body: some View {
        SheetPage("Planification") {
            List {
                Section {
                    Hint(
                        "Proposition de créneaux pour les tâches ouvertes qui ont une durée estimée, " +
                            "sur les 7 prochains jours."
                    )
                    FormError(action.error)
                }
                LoaderContent(loader) { result in content(result) }
            }
        }
        .loads(loader) { try await container.api.get("/api/calendar/suggestions?days=7") }
    }

    @ViewBuilder
    private func content(_ result: Suggestions) -> some View {
        if let issue = result.coursesIssue { Section { CoursesNotice(issue) } }
        if result.suggestions.isEmpty, result.unplanned.isEmpty {
            MessageView(
                icon: "checkmark.circle", title: "Rien à planifier", text: "Ajoutez une durée estimée à vos tâches."
            )
        }
        if !result.suggestions.isEmpty {
            Section {
                ForEach(result.suggestions, id: \.self) { suggestion in
                    HStack(spacing: 12) {
                        RowText(suggestion.title, text: slot(suggestion))
                        Button("Accepter") { accept(suggestion) }.buttonStyle(.bordered).disabled(action.isBusy)
                    }
                }
            }
        }
        if !result.unplanned.isEmpty {
            Section("Non planifiées") {
                ForEach(result.unplanned, id: \.self) { item in
                    RowText(title(item), text: capitalized(unplannedReasons[item.reason] ?? item.reason))
                        .accessibilityElement(children: .combine)
                }
            }
        }
    }

    private func slot(_ suggestion: Suggestion) -> String {
        let zone = container.planner.state.zone
        return "\(fmtDateTime(suggestion.start, zone)) – \(fmtTime(suggestion.end, zone))"
    }

    private func title(_ item: Unplanned) -> String {
        container.planner.state.tasks?.first { $0.id == item.taskId }?.title ?? "Tâche"
    }

    private func accept(_ suggestion: Suggestion) {
        action.run {
            try await container.planner.schedule(suggestion.taskId, start: suggestion.start, end: suggestion.end)
            withAnimation { remove(suggestion) }
            onScheduled()
        }
    }

    private func remove(_ suggestion: Suggestion) {
        loader.data?.suggestions.removeAll { $0 == suggestion }
    }
}
