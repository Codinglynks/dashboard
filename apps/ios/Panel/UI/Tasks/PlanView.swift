import SwiftUI

func coursesIssueText(_ issue: CoursesIssue, _ zone: TimeZone) -> String {
    let school = School.of(issue.school).label
    switch issue.reason {
    case "reauth":
        return "Vos cours ne sont pas pris en compte : votre session \(school) a expiré."
    case "student":
        return "Vos cours ne sont pas pris en compte : choisissez l’élève dans les paramètres."
    case "partial":
        return "Vos cours ne sont pas tous pris en compte : \(school) ne répond pas."
    case "outdated":
        let day = issue.fetchedAt.map { fmtDayShort($0, zone) } ?? ""
        return "Créneaux calculés avec l’emploi du temps du \(day) : \(school) ne répond pas."
    default:
        return "Vos cours ne sont pas pris en compte : \(school) ne répond pas."
    }
}

struct CoursesNotice: View {
    @Environment(AppContainer.self) private var container
    let issue: CoursesIssue?

    init(_ issue: CoursesIssue?) {
        self.issue = issue
    }

    var body: some View {
        if let issue { Notice(coursesIssueText(issue, container.planner.state.zone)) }
    }
}

/// Planifie une tâche dans un créneau libre des sept prochains jours ; l'événement va dans Google Agenda.
struct PlanView: View {
    @Environment(AppContainer.self) private var container
    @Environment(Notifier.self) private var notifier
    @Environment(TaskActions.self) private var actions
    @State private var slots = Loader<FreeSlots>()
    @State private var action = FormAction()
    @State private var minutes: Int
    @State private var selected: Slot?
    @State private var time = ClockTime.midnight
    private let task: PlannerTask

    init(_ task: PlannerTask) {
        self.task = task
        _minutes = State(initialValue: task.estimatedMinutes ?? 45)
    }

    private var zone: TimeZone { container.planner.state.zone }

    private var timing: StartTime? {
        selected.map { startInSlot($0, zone, time, minutes: minutes, now: PanelClock.millis()) }
    }

    private var start: Date? {
        if case .at(let date) = timing { date } else { nil }
    }

    var body: some View {
        SheetPage("Planifier", subtitle: task.title) {
            Form {
                Section {
                    NumberStepper(label: "Durée", value: $minutes, range: 5...480, step: 5) { fmtDuration($0) }
                }
                LoaderContent(slots) { free in days(free) }
            }
            .safeAreaBar(edge: .bottom) {
                SubmitButton("Ajouter à l’agenda", isBusy: action.isBusy) { schedule() }
                    .disabled(start == nil)
                    .padding(.horizontal, 24)
                    .padding(.bottom, 12)
            }
        }
        .loads(slots) {
            let from = Date(millis: PanelClock.millis() / 1000 * 1000)
            let to = from.adding(minutes: 7 * 24 * 60)
            return try await container.api.get("/api/calendar/free-slots\(query(["from": from.iso, "to": to.iso]))")
        }
    }

    @ViewBuilder
    private func days(_ free: FreeSlots) -> some View {
        let days = longEnough(free.slots)
        if let issue = free.coursesIssue { Section { CoursesNotice(issue) } }
        if days.isEmpty {
            MessageView(
                icon: "calendar.badge.exclamationmark",
                title: "Aucun créneau libre assez long dans les 7 prochains jours."
            )
        }
        ForEach(days, id: \.key) { day, slots in
            Section(capitalized(fmtDayLong(day))) {
                ForEach(slots, id: \.self) { slot in
                    SlotRow(slot: slot, zone: zone, isSelected: slot == selected) { pick(slot) }
                    if slot == selected { startTime }
                }
            }
        }
    }

    /// Heure de début, sous le créneau choisi.
    @ViewBuilder private var startTime: some View {
        ClockPicker("Heure de début", time: $time)
        if let start {
            Text("\(fmtTime(start.iso, zone)) – \(fmtTime(start.adding(minutes: minutes).iso, zone))")
                .foregroundStyle(.secondary)
        } else if case .refused(let reason) = timing {
            FormError(reason)
        }
        FormError(action.error)
    }

    private func longEnough(_ slots: [Slot]) -> [(key: Day, value: [Slot])] {
        let now = PanelClock.now()
        let kept = slots.filter { durationMinutes($0.start, $0.end) >= minutes && instantOf($0.end) > now }
        return Dictionary(grouping: kept) { dayOf($0.start, zone) }.sorted { $0.key < $1.key }
    }

    private func pick(_ slot: Slot) {
        // Début du créneau, ou maintenant s'il est déjà entamé.
        let bounds = startBounds(slot, zone, minutes: minutes, now: PanelClock.millis())
        time = bounds?.min ?? instantOf(slot.start).time(in: zone)
        action.error = nil
        withAnimation { selected = slot }
    }

    private func schedule() {
        guard let start else { return }
        let end = start.adding(minutes: minutes)
        action.run {
            try await container.planner.schedule(task.id, start: start.iso, end: end.iso)
            notifier.show("Tâche ajoutée à l’agenda", icon: "checkmark.circle.fill")
            actions.close()
        }
    }
}

private struct SlotRow: View {
    let slot: Slot
    let zone: TimeZone
    let isSelected: Bool
    let onPick: () -> Void

    var body: some View {
        Button {
            onPick()
        } label: {
            HStack {
                RowText(
                    "\(fmtTime(slot.start, zone)) – \(fmtTime(slot.end, zone))",
                    text: "\(fmtDuration(durationMinutes(slot.start, slot.end))) libres"
                )
                if isSelected { Image(systemName: "checkmark").fontWeight(.semibold).foregroundStyle(.tint) }
            }
            .contentShape(.rect)
        }
        .foregroundStyle(.primary)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}
