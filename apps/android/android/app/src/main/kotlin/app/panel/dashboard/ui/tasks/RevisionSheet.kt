package app.panel.dashboard.ui.tasks

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import app.panel.dashboard.R
import app.panel.dashboard.data.api.ApiException
import app.panel.dashboard.data.model.RevisionAvailability
import app.panel.dashboard.data.model.RevisionPlan
import app.panel.dashboard.data.model.RevisionResult
import app.panel.dashboard.domain.Arrangement as Sessions
import app.panel.dashboard.domain.Exam
import app.panel.dashboard.domain.ExamChange
import app.panel.dashboard.domain.PanelClock
import app.panel.dashboard.domain.REVISION_DEFAULT_MINUTES
import app.panel.dashboard.domain.REVISION_MAX_MINUTES
import app.panel.dashboard.domain.REVISION_MAX_SESSIONS
import app.panel.dashboard.domain.REVISION_MIN_MINUTES
import app.panel.dashboard.domain.Revision
import app.panel.dashboard.domain.SessionRow
import app.panel.dashboard.domain.adapt
import app.panel.dashboard.domain.arrange
import app.panel.dashboard.domain.calendarGaps
import app.panel.dashboard.domain.capitalized
import app.panel.dashboard.domain.dateOf
import app.panel.dashboard.domain.daysBetween
import app.panel.dashboard.domain.fmtDateTime
import app.panel.dashboard.domain.fmtDayLong
import app.panel.dashboard.domain.fmtTime
import app.panel.dashboard.domain.revisionOf
import app.panel.dashboard.domain.rowProblem
import app.panel.dashboard.domain.rowsOfPlan
import app.panel.dashboard.domain.text
import app.panel.dashboard.domain.zoneOf
import app.panel.dashboard.ui.components.DateField
import app.panel.dashboard.ui.components.ErrorBox
import app.panel.dashboard.ui.components.FormError
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.LocalIntegrations
import app.panel.dashboard.ui.components.MessageBox
import app.panel.dashboard.ui.components.Notice
import app.panel.dashboard.ui.components.PanelField
import app.panel.dashboard.ui.components.PanelSheet
import app.panel.dashboard.ui.components.SecondaryButton
import app.panel.dashboard.ui.components.SkeletonText
import app.panel.dashboard.ui.components.Stepper
import app.panel.dashboard.ui.components.SubmitButton
import app.panel.dashboard.ui.components.TimeField
import app.panel.dashboard.ui.components.Tone
import app.panel.dashboard.ui.components.plainText
import app.panel.dashboard.ui.components.plannerState
import app.panel.dashboard.ui.components.rememberAction
import app.panel.dashboard.ui.components.rememberLoader
import app.panel.dashboard.ui.navigation.LocalNavigator
import app.panel.dashboard.ui.navigation.SettingsSectionRoute
import java.time.LocalDate
import java.time.ZoneId

private const val MAX_OBJECTIVE = 300
private const val MAX_STATEMENT = 2000
private val MINUTES = REVISION_MIN_MINUTES..REVISION_MAX_MINUTES
private val GOOGLE_ERRORS = setOf("google_error", "google_reauth_required", "google_quota")

private fun sessionsLabel(count: Int, minutes: Int) = "$count séance${if (count > 1) "s" else ""} de $minutes minutes"

private fun daysLabel(days: Int) = when {
    days < 0 -> "passé"
    days == 0 -> "aujourd’hui"
    days == 1 -> "demain"
    else -> "dans $days jours"
}

/** Plan de révision d'un contrôle : séances proposées dans les créneaux libres, rien n'est enregistré avant « Valider ». */
@Composable
fun RevisionSheet(
    exam: Exam,
    revision: Revision?,
    change: ExamChange.Moved?,
    alreadyPlanned: Boolean,
    onClose: () -> Unit,
    onSaved: (RevisionResult) -> Unit,
    onDelete: (RevisionPlan) -> Unit,
) {
    val planner = LocalContainer.current.planner
    val state = plannerState()
    val keep = rememberAction()
    var google by remember { mutableStateOf(true) }
    val availability = rememberLoader("revision", exam.ref, exam.date, revision?.plan?.id, google) {
        planner.availability(exam.date, revision?.plan?.id, google)
    }
    PanelSheet(
        onClose,
        "Réviser",
        "${exam.subject} • ${fmtDayLong(exam.date)} (${daysLabel(daysBetween(state.today, exam.date))})",
    ) {
        if (alreadyPlanned) Notice("Ce contrôle a déjà un plan de révision : le voici.", tone = Tone.INFO)
        if (revision != null && change != null) {
            Notice(
                "${change.text(dateOf(revision.plan.examDate))} Vos séances à faire sont replacées avant cette date ; rien ne " +
                    "change avant validation.",
            )
            FormError(keep.error)
            SecondaryButton(
                "Garder le plan tel quel",
                {
                    keep.run {
                        planner.keepRevision(revision.plan, change)
                        onClose()
                    }
                },
                Modifier.fillMaxWidth(),
            )
        } else if (revision != null) {
            CalendarNotice(exam, null, onDone = null)
        }
        val data = availability.data
        val error = availability.error
        when {
            data != null -> RevisionForm(exam, revision, change, google, data, availability::reload, onClose, onSaved)
            error != null -> {
                ErrorBox(error, availability::reload)
                if (google && error.code in GOOGLE_ERRORS) {
                    SecondaryButton("Continuer sans Google Agenda", { google = false }, Modifier.fillMaxWidth())
                }
            }
            else -> SkeletonText()
        }
        if (revision != null) {
            SecondaryButton("Supprimer le plan", { onDelete(revision.plan) }, Modifier.fillMaxWidth(), R.drawable.ic_delete)
        }
    }
}

@Composable
private fun RevisionForm(
    exam: Exam,
    revision: Revision?,
    change: ExamChange.Moved?,
    google: Boolean,
    availability: RevisionAvailability,
    reload: () -> Unit,
    onClose: () -> Unit,
    onSaved: (RevisionResult) -> Unit,
) {
    val container = LocalContainer.current
    val navigator = LocalNavigator.current
    val state = plannerState()
    val zone = zoneOf(availability.timezone)
    val today = state.today
    val isOver = daysBetween(today, exam.date) < 1
    var planned by remember {
        val now = PanelClock.millis()
        mutableStateOf(
            if (revision == null) {
                arrange(emptyList(), exam.date, availability, now)
            } else {
                val saved = rowsOfPlan(revision.sessions, zone)
                if (change != null && !isOver) adapt(saved, exam.date, availability, now) else Sessions(saved, saved.size, null)
            },
        )
    }
    val rows = planned.rows
    var count by remember { mutableIntStateOf(planned.wanted) }
    var minutes by remember { mutableIntStateOf(rows.find { !it.isDone }?.minutes ?: REVISION_DEFAULT_MINUTES) }
    val action = rememberAction()
    val objectives = rememberAction()
    val problems = rows.map {
        rowProblem(it, rows, exam.date, revision?.plan?.let { plan -> dateOf(plan.examDate) }, availability, PanelClock.millis())
    }
    val open = rows.filter { !it.isDone }

    fun settle(nextCount: Int, nextMinutes: Int) {
        count = nextCount
        minutes = nextMinutes
        planned = arrange(rows, exam.date, availability, PanelClock.millis(), nextCount, nextMinutes)
    }

    fun edit(row: SessionRow, next: SessionRow) {
        action.error = null
        planned = planned.copy(rows = rows.map { if (it.key == row.key) next.copy(kept = true) else it }, shortage = null)
    }

    if (!isOver) {
        val done = rows.count { it.isDone }
        Stepper("Séances", count, { settle(it, minutes) }, maxOf(1, done)..REVISION_MAX_SESSIONS)
        Stepper("Durée", minutes, { settle(count, it) }, MINUTES, step = 5, format = { "$it min" })
    }
    CoursesNotice(availability.coursesIssue, zone)
    planned.shortage?.let { shortage ->
        val shorter = shortage.alternative
        when {
            shortage.placed > 0 || shorter != null -> Notice(
                if (shortage.placed > 0) {
                    "Il n’y a de la place que pour ${sessionsLabel(shortage.placed, shortage.minutes)}."
                } else {
                    "Aucun créneau libre de ${shortage.minutes} minutes avant le contrôle."
                } + shorter?.let { " ${sessionsLabel(it.count, it.minutes)} tiendraient mieux." }.orEmpty(),
                action = shorter?.let { "Proposer" },
                onAction = { shorter?.let { settle(it.count, it.minutes) } },
            )
            else -> MessageBox(
                R.drawable.ic_event_busy,
                "Aucun créneau libre avant le contrôle.",
                action = "Temps libre",
                onAction = {
                    onClose()
                    navigator.open(SettingsSectionRoute("temps-libre"))
                },
            )
        }
    }
    rows.forEachIndexed { index, row ->
        SessionCard(
            row,
            "Séance ${index + 1}",
            exam,
            today,
            zone,
            editable = !isOver && !row.isDone,
            problem = problems[index].takeUnless { isOver },
            onChange = { edit(row, it) },
            onObjective = { text -> planned = planned.copy(rows = rows.map { if (it.key == row.key) it.copy(objective = text) else it }) },
            onRemove = {
                action.error = null
                val others = rows.filter { it.key != row.key }.map { it.copy(kept = true) }
                planned = Sessions(others, others.size, null)
                count = others.size
            },
        )
    }
    if ((availability.aiLinked || availability.aiKeyless) && !isOver && open.isNotEmpty()) {
        SecondaryButton(
            if (objectives.busy) "Recherche d’objectifs…" else "Proposer des objectifs",
            {
                objectives.run {
                    val statement = plainText(
                        container.planner.loadDay(exam.date).find { it.ref == exam.ref }?.content.orEmpty(),
                    ).take(MAX_STATEMENT)
                    val found = if (availability.aiKeyless) {
                        val sessions = open.map { daysBetween(it.date, exam.date).coerceAtLeast(0) to it.minutes }
                        container.keyless.objectives(exam.subject, statement, sessions)
                    } else {
                        container.planner.objectives(exam, statement, open)
                    }
                    // Les séances ont pu changer pendant la réponse : chaque objectif va à la sienne.
                    val byKey = open.map { it.key }.zip(found).toMap()
                    planned = planned.copy(rows = planned.rows.map { it.copy(objective = byKey[it.key] ?: it.objective) })
                }
            },
            Modifier.fillMaxWidth(),
            R.drawable.ic_auto_awesome,
            enabled = !objectives.busy && !action.busy,
        )
        Text(
            if (availability.aiKeyless) {
                "Le début de l’énoncé du contrôle est transmis à OVHcloud."
            } else {
                "L’énoncé du contrôle est transmis à votre IA."
            },
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        FormError(objectives.error)
    }
    if (revision == null && rows.isNotEmpty()) {
        Text(
            "Rien n’est ajouté à votre agenda avant validation.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
    FormError(action.error)
    if (!isOver) {
        SubmitButton(
            "Valider",
            {
                action.run {
                    try {
                        onSaved(container.planner.saveRevision(revision?.plan, exam, rows, google))
                    } catch (error: ApiException) {
                        // L'agenda a changé entre-temps : l'erreur s'affiche aussi sous la séance concernée.
                        if (error.code == "slot_busy") reload()
                        throw error
                    }
                }
            },
            Modifier.fillMaxWidth(),
            action.busy,
            rows.isNotEmpty() && problems.all { it == null } && !objectives.busy,
        )
    }
}

@Composable
private fun SessionCard(
    row: SessionRow,
    name: String,
    exam: Exam,
    today: LocalDate,
    zone: ZoneId,
    editable: Boolean,
    problem: String?,
    onChange: (SessionRow) -> Unit,
    onObjective: (String) -> Unit,
    onRemove: () -> Unit,
) = Surface(Modifier.fillMaxWidth(), RoundedCornerShape(20.dp), MaterialTheme.colorScheme.surfaceContainerHigh) {
    Column(Modifier.padding(16.dp), Arrangement.spacedBy(12.dp)) {
        val before = daysBetween(row.date, exam.date)
        val slot = row.slot(zone)
        Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween, Alignment.CenterVertically) {
            Text(
                if (before > 0) "$name • J-$before" else name,
                style = MaterialTheme.typography.titleMediumEmphasized,
            )
            if (editable) TextButton(onRemove) { Text("Retirer") }
        }
        if (editable) {
            DateField(
                "Jour",
                row.date,
                { it?.let { date -> onChange(row.copy(date = date)) } },
                Modifier.fillMaxWidth(),
                min = today,
                max = exam.date.minusDays(1),
            )
            TimeField("Début (fin à ${fmtTime(slot.end, zone)})", row.time, { onChange(row.copy(time = it)) }, Modifier.fillMaxWidth())
        } else {
            Text(
                (if (row.isDone) "Faite : " else "") +
                    "${capitalized(fmtDayLong(row.date))}, ${fmtTime(slot.start, zone)} – ${fmtTime(slot.end, zone)}",
            )
        }
        FormError(problem)
        row.objective?.let { objective ->
            if (editable) {
                PanelField("Objectif", objective, { onObjective(it.take(MAX_OBJECTIVE)) }, singleLine = false)
            } else {
                Text(objective, style = MaterialTheme.typography.bodyMedium)
            }
        }
    }
}

/** Séances que Google Agenda n'a pas reçues, et « Réessayer ». [onDone] : fenêtre à part, fermée quand tout est passé. */
@Composable
fun CalendarNotice(exam: Exam, error: String?, onDone: (() -> Unit)?) {
    val planner = LocalContainer.current.planner
    val google = LocalIntegrations.current.google
    val state = plannerState()
    val zone = state.zone
    val action = rememberAction()
    val revision = revisionOf(exam.ref, state.followed.plans, state.tasks.orEmpty())
    val sessions = revision?.sessions.orEmpty()
    val gaps = calendarGaps(exam.ref, sessions, state.removals)
    // Plan créé sans Google Agenda : il n'y va que si on le demande.
    val absent = google.canPlan && sessions.any { !it.isDone } && sessions.all { it.calendarState == null }
    if (gaps == null && !absent && onDone == null) return

    val missing = sessions.filter { it.calendarState == "pending" && it.calendarEventId == null }.mapNotNull { it.scheduledStart }
    val outdated = sessions.filter { it.calendarState == "pending" && it.calendarEventId != null }.mapNotNull { it.scheduledStart }
    val removed = state.removals.filter { it.homeworkRef == exam.ref }.map { it.start }

    fun dates(starts: List<String>) = starts.joinToString(" ; ") { fmtDateTime(it, zone) } + "."
    val added = sessions.size - missing.size
    val lines = buildList {
        if (gaps == null) add(if (absent) "Ce plan n’est pas dans Google Agenda." else "Tout est à jour.")
        if (missing.isNotEmpty()) {
            val s = if (added > 1) "s" else ""
            add(
                (if (added == 0) "Aucune séance ajoutée à Google Agenda." else "$added séance$s sur ${sessions.size} ajoutée$s à Google Agenda.") +
                    " Il manque : ${dates(missing)}",
            )
        }
        if (outdated.isNotEmpty()) add("Google Agenda n’est pas à jour pour : ${dates(outdated)}")
        if (removed.isNotEmpty()) {
            add("Supprimée${if (removed.size > 1) "s" else ""}, mais encore dans Google Agenda : ${dates(removed)}")
        }
    }
    val canSend = gaps != null || absent
    Notice(
        lines.joinToString("\n"),
        tone = if (gaps == null) Tone.INFO else Tone.WARNING,
        icon = R.drawable.ic_calendar_month,
        action = when {
            !canSend || action.busy -> null
            gaps != null -> "Réessayer"
            else -> "Ajouter"
        },
        onAction = {
            action.run {
                val failure = if (revision != null) {
                    planner.sendRevision(revision.plan.id)
                } else {
                    planner.syncRevisions(force = true)
                    null
                }
                if (failure != null) throw ApiException(409, "calendar", failure)
                onDone?.invoke()
            }
        },
    )
    FormError((action.error ?: error).takeIf { gaps != null })
}
