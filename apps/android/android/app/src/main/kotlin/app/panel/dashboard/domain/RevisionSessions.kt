package app.panel.dashboard.domain

import app.panel.dashboard.data.model.RevisionAvailability
import app.panel.dashboard.data.model.Slot
import app.panel.dashboard.data.model.Task
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.util.UUID

/* Séances de la fenêtre « Réviser », portées de panel/revision/sessions.ts. */

data class SessionRow(
    val key: String,
    /** Séance déjà enregistrée. */
    val task: Task? = null,
    val date: LocalDate,
    val time: LocalTime,
    val minutes: Int,
    val objective: String? = null,
    /** Enregistrée ou réglée à la main : un autre nombre de séances ne la déplace pas. */
    val kept: Boolean,
) {
    val isDone get() = task?.isDone == true

    fun slot(zone: ZoneId): Slot {
        val start = date.atTime(time).atZone(zone).toInstant()
        return Slot(start.toString(), start.plusSeconds(minutes * 60L).toString())
    }
}

private fun rowOf(slot: Slot, zone: ZoneId, key: String, kept: Boolean, task: Task? = null, objective: String? = null): SessionRow {
    val start = instantOf(slot.start).atZone(zone)
    return SessionRow(key, task, start.toLocalDate(), start.toLocalTime(), durationMinutes(slot.start, slot.end), objective, kept)
}

fun rowsOfPlan(tasks: List<Task>, zone: ZoneId): List<SessionRow> = tasks
    .filter { it.scheduledStart != null && it.scheduledEnd != null }
    .sortedBy { it.scheduledStart }
    .map { rowOf(Slot(it.scheduledStart!!, it.scheduledEnd!!), zone, it.id, kept = true, task = it, objective = it.description) }

data class Shortage(val placed: Int, val minutes: Int, val alternative: Alternative?)

data class Arrangement(val rows: List<SessionRow>, val wanted: Int, val shortage: Shortage?)

/** Séances pour ce nombre et cette durée. Celles déjà faites ou réglées à la main restent à leur place. */
fun arrange(
    rows: List<SessionRow>,
    examDate: LocalDate,
    availability: RevisionAvailability,
    now: Long,
    count: Int? = null,
    minutes: Int = REVISION_DEFAULT_MINUTES,
): Arrangement {
    val zone = zoneOf(availability.timezone)
    val done = rows.filter { it.isDone }
    val open = rows.filter { it.kept && !it.isDone }.map { it.copy(minutes = minutes) }
    // Moins de séances : les plus proches du contrôle restent.
    val kept = done + if (count == null) open else open.takeLast((count - done.size).coerceIn(0, open.size))
    val proposal = proposeRevision(examDate, availability, now, count, minutes, kept.map { it.slot(zone) })
    // Les objectifs déjà proposés passent aux séances replacées.
    val objectives = rows.filter { !it.kept && !it.isDone }.map { it.objective }.toMutableList()
    val added = proposal.sessions.map {
        rowOf(it, zone, "new-${UUID.randomUUID()}", kept = false, objective = objectives.removeFirstOrNull())
    }
    val all = (kept + added).sortedWith(compareBy({ it.date }, { it.time }))
    val shortage = if (all.size < proposal.wanted) Shortage(all.size, minutes, proposal.alternative) else null
    return Arrangement(all, proposal.wanted, shortage)
}

/** Contrôle déplacé : les séances faites restent, les autres sont replacées avant sa nouvelle date. */
fun adapt(rows: List<SessionRow>, examDate: LocalDate, availability: RevisionAvailability, now: Long): Arrangement {
    val open = rows.filterNot { it.isDone }.toMutableList()
    val arranged = arrange(
        rows.filter { it.isDone },
        examDate,
        availability,
        now,
        rows.size,
        open.firstOrNull()?.minutes ?: REVISION_DEFAULT_MINUTES,
    )
    return arranged.copy(
        // Même séance, autre heure : son événement Google Agenda est déplacé, pas recréé.
        rows = arranged.rows.map { row ->
            val before = if (row.isDone) null else open.removeFirstOrNull()
            if (before == null) row else row.copy(key = before.key, task = before.task, objective = before.objective)
        },
    )
}

/** Motif de refus de la séance, ou `null`. Une séance laissée telle quelle n'est pas revérifiée. */
fun rowProblem(
    row: SessionRow,
    rows: List<SessionRow>,
    examDate: LocalDate,
    planDate: LocalDate?,
    availability: RevisionAvailability,
    now: Long,
): String? {
    if (row.isDone) return null
    val zone = zoneOf(availability.timezone)
    val slot = row.slot(zone)
    val task = row.task
    if (task != null && planDate == examDate && task.scheduledStart != null && task.scheduledEnd != null &&
        instantOf(task.scheduledStart) == instantOf(slot.start) && instantOf(task.scheduledEnd) == instantOf(slot.end)
    ) {
        return null
    }
    val others = rows.filter { it.key != row.key && !it.isDone }.map { it.slot(zone) }
    return revisionSessionProblem(slot, examDate, zone, availability.busy, others, now)
}
