import SwiftUI

private let zones = [
    "Europe/Paris", "Europe/Brussels", "Europe/Zurich", "Europe/London", "America/Montreal", "America/New_York",
    "Africa/Casablanca", "Indian/Reunion", "Pacific/Noumea", "UTC",
]

private struct Weekday: Identifiable {
    /// 0 = dimanche, comme dans l'API.
    let id: Int
    let label: String

    static let all = [
        Weekday(id: 1, label: "Lun"), Weekday(id: 2, label: "Mar"), Weekday(id: 3, label: "Mer"),
        Weekday(id: 4, label: "Jeu"), Weekday(id: 5, label: "Ven"), Weekday(id: 6, label: "Sam"),
        Weekday(id: 0, label: "Dim"),
    ]
}

private struct Pause: Identifiable {
    let id = UUID()
    var range: TimeRange
}

struct FreeTimeSettings: View {
    @Environment(AppContainer.self) private var container
    @State private var loader = Loader<TimeSettings>()

    var body: some View {
        Form {
            LoaderContent(loader) { saved in
                FreeTimeFields(saved: saved) { loader.data = $0 }
            }
        }
        .loads(loader) { try await container.api.get("/api/settings") }
    }
}

private struct FreeTimeFields: View {
    private static let maxPauses = 6

    @Environment(AppContainer.self) private var container
    @Environment(Notifier.self) private var notifier
    @State private var action = FormAction()
    @State private var rules: TimeSettings
    /// Pauses en cours de réglage : une identité propre, pour en retirer une sans toucher aux autres.
    @State private var pauses: [Pause]
    private let saved: TimeSettings
    private let onSaved: (TimeSettings) -> Void

    init(saved: TimeSettings, onSaved: @escaping (TimeSettings) -> Void) {
        self.saved = saved
        self.onSaved = onSaved
        _rules = State(initialValue: saved)
        _pauses = State(initialValue: saved.breaks.map { Pause(range: $0) })
    }

    private var choices: [String] { zones.contains(saved.timezone) ? zones : zones + [saved.timezone] }

    private var edited: TimeSettings {
        var edited = rules
        edited.breaks = pauses.map(\.range)
        return edited
    }

    var body: some View {
        Section {
            Picker("Fuseau horaire", selection: $rules.timezone) {
                ForEach(choices, id: \.self) { Text($0).tag($0) }
            }
            ClockRow(label: "Début de journée", text: $rules.dayStart)
            ClockRow(label: "Fin de journée", text: $rules.dayEnd)
        } footer: {
            Text("Ces règles servent à calculer vos créneaux libres (agenda, planification des tâches).")
        }
        Section {
            NumberStepper(
                label: "Créneau minimum", value: $rules.minSlotMinutes, range: 10...240, step: 5, format: fmtDuration
            )
            NumberStepper(
                label: "Temps de trajet", value: $rules.travelMinutes, range: 0...240, step: 5, format: fmtDuration
            )
        } footer: {
            Text(
                """
                Prévu quand un événement de Google Agenda a lieu à un autre endroit. 0 pour ne prévoir aucun trajet.
                """
            )
        }
        Section {
            Toggle("Retirer l’heure du déjeuner", isOn: $rules.lunchEnabled.animation())
            if rules.lunchEnabled {
                ClockRow(label: "Début du déjeuner", text: $rules.lunchStart)
                ClockRow(label: "Fin du déjeuner", text: $rules.lunchEnd)
            }
        }
        pausesSection
        Section("Jours sans créneau libre") { weekdays }
        Section {
            FormError(action.error)
            SubmitButton("Enregistrer les règles", isBusy: action.isBusy, action: save).disabled(edited == saved)
        }
    }

    private var pausesSection: some View {
        Section {
            ForEach($pauses) { $pause in
                PauseRow(range: $pause.range) { remove(pause) }
            }
            if pauses.isEmpty { Text("Aucune autre pause.").foregroundStyle(.secondary) }
        } header: {
            SectionHeader("Autres pauses", action: pauses.count < Self.maxPauses ? "Ajouter" : nil, onAction: addPause)
        }
    }

    private var weekdays: some View {
        FlowLayout {
            ForEach(Weekday.all) { day in
                Toggle(day.label, isOn: Binding { rules.excludedDays.contains(day.id) } set: { exclude(day, $0) })
                    .toggleStyle(.button)
                    .buttonStyle(.bordered)
                    .buttonBorderShape(.capsule)
                    .frame(minHeight: 44)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func addPause() {
        withAnimation { pauses.append(Pause(range: TimeRange(start: "12:00", end: "13:00"))) }
    }

    private func remove(_ pause: Pause) {
        withAnimation { pauses.removeAll { $0.id == pause.id } }
    }

    private func exclude(_ day: Weekday, _ isExcluded: Bool) {
        if isExcluded { rules.excludedDays.append(day.id) } else { rules.excludedDays.removeAll { $0 == day.id } }
    }

    private func save() {
        let rules = edited
        action.run {
            try await container.api.put("/api/settings", payload(rules))
            container.planner.setZone(zoneOf(rules.timezone))
            onSaved(rules)
            notifier.show("Règles enregistrées : les créneaux libres sont recalculés.", icon: "checkmark.circle.fill")
        }
    }

    private func payload(_ rules: TimeSettings) -> JSON {
        let breaks = rules.breaks.map { JSON.object(["start": .string($0.start), "end": .string($0.end)]) }
        return [
            "timezone": .string(rules.timezone),
            "dayStart": .string(rules.dayStart),
            "dayEnd": .string(rules.dayEnd),
            "breaks": .array(breaks),
            "lunchEnabled": .bool(rules.lunchEnabled),
            "lunchStart": .string(rules.lunchStart),
            "lunchEnd": .string(rules.lunchEnd),
            "excludedDays": .array(rules.excludedDays.map(JSON.int)),
            "minSlotMinutes": .int(rules.minSlotMinutes),
            "travelMinutes": .int(rules.travelMinutes),
        ]
    }
}

/// Heure « HH:MM » d'une règle.
private struct ClockRow: View {
    let label: String
    @Binding var text: String

    var body: some View {
        ClockPicker(label, time: Binding { ClockTime(text) ?? .midnight } set: { text = "\($0)" })
    }
}

private struct PauseRow: View {
    @Binding var range: TimeRange
    let onRemove: () -> Void

    var body: some View {
        HStack(spacing: 12) {
            VStack(spacing: 8) {
                ClockRow(label: "Début", text: $range.start)
                ClockRow(label: "Fin", text: $range.end)
            }
            Button(role: .destructive, action: onRemove) {
                Image(systemName: "trash").frame(minWidth: 44, minHeight: 44).contentShape(.rect)
            }
            .buttonStyle(.borderless)
            .accessibilityLabel("Retirer cette pause")
        }
        .swipeActions { Button("Retirer", systemImage: "trash", role: .destructive, action: onRemove) }
    }
}
