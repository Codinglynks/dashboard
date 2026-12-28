import Foundation

/* Séances de la fenêtre « Réviser », portées de panel/revision/sessions.ts. */

struct SessionRow: Equatable, Identifiable, Sendable {
    var key: String
    /// Séance déjà enregistrée.
    var task: PlannerTask?
    var date: Day
    var time: ClockTime
    var minutes: Int
    var objective: String?
    /// Enregistrée ou réglée à la main : un autre nombre de séances ne la déplace pas.
    var kept: Bool

    var id: String { key }

    var isDone: Bool { task?.isDone == true }

    func slot(_ zone: TimeZone) -> Slot {
        let start = instant(date, time, zone)
        return Slot(start: start.iso, end: start.adding(minutes: minutes).iso)
    }
}

private func rowOf(
    _ slot: Slot,
    _ zone: TimeZone,
    key: String,
    kept: Bool,
    task: PlannerTask? = nil,
    objective: String? = nil
) -> SessionRow {
    let start = instantOf(slot.start)
    return SessionRow(
        key: key,
        task: task,
        date: start.day(in: zone),
        time: start.time(in: zone),
        minutes: durationMinutes(slot.start, slot.end),
        objective: objective,
        kept: kept
    )
}

func rowsOfPlan(_ tasks: [PlannerTask], _ zone: TimeZone) -> [SessionRow] {
    let planned: [(slot: Slot, task: PlannerTask)] = tasks.compactMap { task in
        guard let start = task.scheduledStart, let end = task.scheduledEnd else { return nil }
        return (Slot(start: start, end: end), task)
    }
    return planned.sorted { $0.slot.start < $1.slot.start }.map { slot, task in
        rowOf(slot, zone, key: task.id, kept: true, task: task, objective: task.description)
    }
}

struct Shortage: Equatable, Sendable {
    let placed: Int
    let minutes: Int
    let alternative: Alternative?
}

struct Arrangement: Equatable, Sendable {
    var rows: [SessionRow]
    let wanted: Int
    let shortage: Shortage?
}

/// Séances pour ce nombre et cette durée. Celles déjà faites ou réglées à la main restent à leur place.
func arrange(
    _ rows: [SessionRow],
    _ examDate: Day,
    _ availability: RevisionAvailability,
    now: Int,
    count: Int? = nil,
    minutes: Int = revisionDefaultMinutes
) -> Arrangement {
    let zone = zoneOf(availability.timezone)
    let done = rows.filter(\.isDone)
    var open = rows.filter { $0.kept && !$0.isDone }
    for index in open.indices { open[index].minutes = minutes }
    // Moins de séances : les plus proches du contrôle restent.
    if let count { open = Array(open.suffix(max(0, count - done.count))) }
    let kept = done + open
    let proposal = proposeRevision(
        examDate,
        availability,
        now: now,
        count: count,
        minutes: minutes,
        kept: kept.map { $0.slot(zone) }
    )
    // Les objectifs déjà proposés passent aux séances replacées.
    let objectives = rows.filter { !$0.kept && !$0.isDone }.map(\.objective)
    var all = kept
    for (index, slot) in proposal.sessions.enumerated() {
        let objective = index < objectives.count ? objectives[index] : nil
        all.append(rowOf(slot, zone, key: "new-\(UUID().uuidString)", kept: false, objective: objective))
    }
    all.sort { ($0.date, $0.time) < ($1.date, $1.time) }
    let shortage = all.count < proposal.wanted
        ? Shortage(placed: all.count, minutes: minutes, alternative: proposal.alternative)
        : nil
    return Arrangement(rows: all, wanted: proposal.wanted, shortage: shortage)
}

/// Contrôle déplacé : les séances faites restent, les autres sont replacées avant sa nouvelle date.
func adapt(_ rows: [SessionRow], _ examDate: Day, _ availability: RevisionAvailability, now: Int) -> Arrangement {
    var open = ArraySlice(rows.filter { !$0.isDone })
    var arranged = arrange(
        rows.filter(\.isDone),
        examDate,
        availability,
        now: now,
        count: rows.count,
        minutes: open.first?.minutes ?? revisionDefaultMinutes
    )
    // Même séance, autre heure : son événement Google Agenda est déplacé, pas recréé.
    for index in arranged.rows.indices where !arranged.rows[index].isDone {
        guard let before = open.popFirst() else { break }
        arranged.rows[index].key = before.key
        arranged.rows[index].task = before.task
        arranged.rows[index].objective = before.objective
    }
    return arranged
}

/// Motif de refus de la séance, ou nil. Une séance laissée telle quelle n'est pas revérifiée.
func rowProblem(
    _ row: SessionRow,
    _ rows: [SessionRow],
    _ examDate: Day,
    planDate: Day?,
    _ availability: RevisionAvailability,
    now: Int
) -> String? {
    if row.isDone { return nil }
    let zone = zoneOf(availability.timezone)
    let slot = row.slot(zone)
    if planDate == examDate, let start = row.task?.scheduledStart, let end = row.task?.scheduledEnd,
       instantOf(start) == instantOf(slot.start), instantOf(end) == instantOf(slot.end) {
        return nil
    }
    let others = rows.filter { $0.key != row.key && !$0.isDone }.map { $0.slot(zone) }
    return revisionSessionProblem(slot, examDate, zone, busy: availability.busy, others: others, now: now)
}
