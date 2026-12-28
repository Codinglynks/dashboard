package app.panel.dashboard.ui.home

import androidx.annotation.DrawableRes
import androidx.compose.animation.animateBounds
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.staggeredgrid.LazyVerticalStaggeredGrid
import androidx.compose.foundation.lazy.staggeredgrid.StaggeredGridCells
import androidx.compose.foundation.lazy.staggeredgrid.StaggeredGridItemSpan
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.LookaheadScope
import androidx.compose.ui.layout.layout
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.offset
import androidx.lifecycle.compose.LifecycleResumeEffect
import app.panel.dashboard.R
import app.panel.dashboard.data.model.FreeSlots
import app.panel.dashboard.data.model.MailReply
import app.panel.dashboard.data.model.MailSummary
import app.panel.dashboard.data.model.Section
import app.panel.dashboard.data.model.TodayView
import app.panel.dashboard.data.repo.quietly
import app.panel.dashboard.domain.Grade
import app.panel.dashboard.domain.HomeworkItem
import app.panel.dashboard.domain.TaskItem
import app.panel.dashboard.domain.capitalized
import app.panel.dashboard.domain.dateOf
import app.panel.dashboard.domain.daysBetween
import app.panel.dashboard.domain.durationMinutes
import app.panel.dashboard.domain.fmtDayLong
import app.panel.dashboard.domain.fmtDayShort
import app.panel.dashboard.domain.fmtDuration
import app.panel.dashboard.domain.fmtTime
import app.panel.dashboard.domain.relativeDay
import app.panel.dashboard.domain.relativeDue
import app.panel.dashboard.domain.subjectTitle
import app.panel.dashboard.domain.zoneOf
import app.panel.dashboard.ui.components.Appear
import app.panel.dashboard.ui.components.Arrival
import app.panel.dashboard.ui.components.Bone
import app.panel.dashboard.ui.components.ErrorBox
import app.panel.dashboard.ui.components.ItemGroup
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.LocalGrades
import app.panel.dashboard.ui.components.LocalIntegrations
import app.panel.dashboard.ui.components.Page
import app.panel.dashboard.ui.components.PageAction
import app.panel.dashboard.ui.components.PagePadding
import app.panel.dashboard.ui.components.PanelIcon
import app.panel.dashboard.ui.components.PanelListItem
import app.panel.dashboard.ui.components.Place
import app.panel.dashboard.ui.components.SchoolErrorBox
import app.panel.dashboard.ui.components.SchoolNotLinked
import app.panel.dashboard.ui.components.SchoolReauthNotice
import app.panel.dashboard.ui.components.SectionTitle
import app.panel.dashboard.ui.components.ShapedIcon
import app.panel.dashboard.ui.components.Skeleton
import app.panel.dashboard.ui.components.SkeletonList
import app.panel.dashboard.ui.components.plannerState
import app.panel.dashboard.ui.components.rememberLoader
import app.panel.dashboard.ui.grades.GradeCard
import app.panel.dashboard.ui.grades.GradeSheet
import app.panel.dashboard.ui.grades.rememberGradeBook
import app.panel.dashboard.ui.more.Avatar
import app.panel.dashboard.ui.navigation.AgendaRoute
import app.panel.dashboard.ui.navigation.GmailRoute
import app.panel.dashboard.ui.navigation.GradesRoute
import app.panel.dashboard.ui.navigation.HomeworkRoute
import app.panel.dashboard.ui.navigation.LocalNavigator
import app.panel.dashboard.ui.navigation.MailThreadRoute
import app.panel.dashboard.ui.navigation.NotebookRoute
import app.panel.dashboard.ui.navigation.SettingsSectionRoute
import app.panel.dashboard.ui.navigation.gmailAvailable
import app.panel.dashboard.ui.tasks.CoursesNotice
import app.panel.dashboard.ui.tasks.LocalTaskActions
import app.panel.dashboard.ui.tasks.NotebookRow
import app.panel.dashboard.ui.tasks.TaskAction
import app.panel.dashboard.ui.tasks.TaskRow
import app.panel.dashboard.ui.theme.card
import app.panel.dashboard.ui.theme.subjectColors
import java.time.ZoneId
import kotlinx.coroutines.launch

private val SECTION_ERRORS = mapOf(
    "google_disabled" to "Google n’est pas configuré sur cette instance.",
    "google_not_connected" to "Connectez Google Calendar dans les paramètres pour afficher votre agenda.",
    "google_reauth_required" to "La connexion Google a expiré : reconnectez-la dans les paramètres.",
    "google_error" to "Google est momentanément indisponible.",
)

fun sectionError(code: String?) = SECTION_ERRORS[code] ?: "Indisponible pour le moment."

@Composable
fun HomeScreen() {
    val container = LocalContainer.current
    val linked = LocalIntegrations.current
    val planner = plannerState()
    val navigator = LocalNavigator.current
    val tasks = LocalTaskActions.current
    val grades = LocalGrades.current
    val today = rememberLoader("today") { container.api.get<TodayView>("/api/dashboard/today") }
    // Chargés à part : un emploi du temps lent ne retarde pas le reste.
    val slots = rememberLoader("today-slots", linked.school.needsReauth) {
        container.api.get<Section<FreeSlots>>("/api/dashboard/today/slots")
    }
    LifecycleResumeEffect(Unit) {
        if (!today.loading) today.reload()
        onPauseOrDispose { }
    }
    Page(
        "Accueil",
        subtitle = capitalized(fmtDayLong(planner.today)),
        actions = {
            IconButton({ navigator.open(SettingsSectionRoute("compte")) }, Modifier.padding(end = 8.dp).size(48.dp)) {
                Avatar(Modifier.semantics { contentDescription = "Compte" }, 40.dp)
            }
        },
        floatingAction = {
            PageAction("Tâche", R.drawable.ic_add, "Nouvelle tâche") { tasks.open(TaskAction.Create()) }
        },
        refreshing = today.refreshing,
        busy = today.updating || slots.updating || grades?.updating == true,
        onRefresh = {
            today.refresh()
            slots.reload()
            grades?.reload()
            container.scope.launch {
                quietly { container.planner.loadTasks() }
                quietly { container.planner.loadHomework() }
            }
        },
    ) { padding ->
        LazyVerticalStaggeredGrid(
            StaggeredGridCells.Adaptive(340.dp),
            Modifier.fillMaxSize(),
            contentPadding = PaddingValues(
                start = PagePadding,
                end = PagePadding,
                top = padding.calculateTopPadding(),
                bottom = padding.calculateBottomPadding() + 96.dp,
            ),
            verticalItemSpacing = 12.dp,
            horizontalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            if (linked.school.linked) {
                item("grades", span = StaggeredGridItemSpan.FullLine) {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        SchoolReauthNotice()
                        LastGrades()
                    }
                }
                item("exams") { Exams() }
            } else {
                item("school", span = StaggeredGridItemSpan.FullLine) {
                    SchoolNotLinked("vos notes, le cahier de texte et l’emploi du temps")
                }
            }
            item("notebook") { NotebookPreview() }
            today.error?.takeIf { today.data == null }?.let { error -> item("error") { ErrorBox(error, today::reload) } }
            val view = today.data
            val zone = zoneOf(view?.timezone)
            if (linked.gmailAvailable && view?.mails?.data?.toReply?.isNotEmpty() == true) {
                item("reply") { MailsToReply(view, zone) }
            }
            if (linked.google.enabled && (view != null || today.loading)) item("agenda") { TodayAgenda(view, zone) }
            item("slots") {
                HomeSection("Créneaux libres", AgendaRoute) {
                    val free = slots.data
                    val error = slots.error
                    if (free == null && error != null) ErrorBox(error, slots::reload)
                    else Arrival(free, skeleton = { SkeletonList(rows = 2) }) {
                        if (!it.ok || it.data == null) EmptyLine(sectionError(it.error), R.drawable.ic_info)
                        else FreeSlotList(it.data, planner.zone)
                    }
                }
            }
            if (view != null || today.loading) item("tasks") { PriorityTasks(view) }
            if (linked.gmailAvailable && (view != null || today.loading)) item("mails") { UnreadMails(view, zone) }
        }
    }
}

@Composable
private fun HomeSection(title: String, route: Any?, content: @Composable () -> Unit) {
    val navigator = LocalNavigator.current
    Column(Modifier.fillMaxWidth()) {
        SectionTitle(title, action = if (route == null) null else "Voir", onAction = { route?.let(navigator::openTab) })
        content()
    }
}

/** Section vide : une ligne discrète, pas une page. */
@Composable
fun EmptyLine(text: String, @DrawableRes icon: Int = R.drawable.ic_check) = Surface(
    Modifier.fillMaxWidth(),
    RoundedCornerShape(16.dp),
    MaterialTheme.colorScheme.card,
    MaterialTheme.colorScheme.onSurfaceVariant,
) {
    Row(Modifier.padding(16.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
        PanelIcon(icon)
        Text(text, style = MaterialTheme.typography.bodyMedium)
    }
}

@Composable
private fun LastGrades() {
    val loader = LocalGrades.current ?: return
    var opened by remember { mutableStateOf<Grade?>(null) }
    HomeSection("Dernières notes", GradesRoute) {
        val data = loader.data
        val error = loader.error
        if (data == null && error != null) {
            SchoolErrorBox(error, loader::reload)
        } else {
            Arrival(data, skeleton = { SkeletonGradeCards() }) { loaded ->
                val last = rememberGradeBook(loaded).lastGrades
                if (last.isEmpty()) {
                    EmptyLine("Aucune note pour le moment.", R.drawable.ic_leaderboard)
                } else {
                    Row(
                        Modifier.edgeToEdge().horizontalScroll(rememberScrollState()).padding(horizontal = PagePadding),
                        Arrangement.spacedBy(8.dp),
                    ) {
                        last.forEachIndexed { index, grade -> Appear(index = index) { GradeCard(grade) { opened = grade } } }
                    }
                }
            }
        }
    }
    opened?.let { GradeSheet(it) { opened = null } }
}

/** Aux mesures de [GradeCard]. */
@Composable
private fun SkeletonGradeCards() = Skeleton {
    Row(Modifier.edgeToEdge().horizontalScroll(rememberScrollState(), false).padding(horizontal = PagePadding), Arrangement.spacedBy(8.dp)) {
        repeat(4) { Bone(Modifier.size(168.dp, 132.dp), RoundedCornerShape(24.dp)) }
    }
}

/** Déborde des marges de la page : les cartes défilent jusqu'au bord de l'écran. */
private fun Modifier.edgeToEdge() = layout { measurable, constraints ->
    val margin = PagePadding.roundToPx()
    val placeable = measurable.measure(constraints.offset(horizontal = 2 * margin))
    layout(placeable.width - 2 * margin, placeable.height) { placeable.place(-margin, 0) }
}

@Composable
private fun Exams() {
    val planner = plannerState()
    val navigator = LocalNavigator.current
    val exams = planner.homework.filterKeys { it >= planner.today }.toSortedMap().values.flatten().filter { it.isExam }.take(4)
    HomeSection("Prochains contrôles", null) {
        Arrival(exams.takeIf { it.isNotEmpty() || planner.homeworkLoaded }, skeleton = { SkeletonList(rows = 2) }) { coming ->
            if (coming.isEmpty()) EmptyLine("Aucun contrôle prévu.")
            else ItemGroup(coming, key = { it.key }) { exam, place ->
                val colors = subjectColors(exam.subject)
                val days = daysBetween(planner.today, exam.date)
                PanelListItem(
                    subjectTitle(exam.subject),
                    place = place,
                    text = capitalized(fmtDayLong(exam.date)),
                    leading = { ShapedIcon(R.drawable.ic_assignment, container = colors.container, content = colors.content) },
                    trailing = { Text(if (days == 0) "Aujourd’hui" else "J-$days", style = MaterialTheme.typography.labelLargeEmphasized) },
                    onClick = { navigator.open(HomeworkRoute(exam.date.toString(), exam.id)) },
                )
            }
        }
    }
}

/** Les deux prochains jours où il reste quelque chose à faire. */
@Composable
private fun NotebookPreview() {
    val planner = plannerState()
    val linked = LocalIntegrations.current
    val days = planner.notebook.filterKeys { it >= planner.today }
        .mapValues { (_, items) -> items.filter { !it.isDone && (it is TaskItem || (it as HomeworkItem).isHomework) } }
        .filterValues { it.isNotEmpty() }
        .entries.take(2)
    HomeSection("Cahier de texte", NotebookRoute) {
        val known = days.isNotEmpty() || (planner.tasks != null && (planner.homeworkLoaded || !linked.schoolReady))
        Arrival(days.takeIf { known }) { shown ->
            if (shown.isEmpty()) EmptyLine("Rien à faire pour le moment.")
            else LookaheadScope {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    shown.forEach { (date, items) ->
                        key(date) {
                            // Un jour terminé s'en va : le suivant glisse à sa place.
                            Column(Modifier.animateBounds(this@LookaheadScope), Arrangement.spacedBy(8.dp)) {
                                Text(
                                    relativeDay(date, planner.zone),
                                    style = MaterialTheme.typography.labelLarge,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.padding(start = 8.dp),
                                )
                                ItemGroup(items.take(5), key = { it.key }) { item, place -> NotebookRow(item, place) }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun TodayAgenda(view: TodayView?, zone: ZoneId) = HomeSection("Agenda du jour", AgendaRoute) {
    Arrival(view?.events) { events ->
        when {
            !events.ok -> EmptyLine(sectionError(events.error), R.drawable.ic_info)
            events.data.isNullOrEmpty() -> EmptyLine("Rien de prévu aujourd’hui dans votre agenda.")
            else -> ItemGroup(events.data) { event, place ->
                PanelListItem(
                    event.title,
                    place = place,
                    text = listOfNotNull(
                        if (event.allDay) "Journée" else "${fmtTime(event.start, zone)} – ${fmtTime(event.end, zone)}",
                        event.location,
                    ).joinToString(" • "),
                    leading = { ShapedIcon(if (event.taskId != null) R.drawable.ic_task_alt else R.drawable.ic_calendar_month) },
                )
            }
        }
    }
}

@Composable
private fun FreeSlotList(free: FreeSlots, zone: ZoneId) = Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    CoursesNotice(free.coursesIssue, zone)
    if (free.slots.isEmpty()) {
        EmptyLine("Aucun créneau libre aujourd’hui.", R.drawable.ic_event_busy)
    } else {
        ItemGroup(free.slots) { slot, place ->
            PanelListItem(
                "${fmtTime(slot.start, zone)} – ${fmtTime(slot.end, zone)}",
                place = place,
                leading = { ShapedIcon(R.drawable.ic_coffee) },
                trailing = { Text(fmtDuration(durationMinutes(slot.start, slot.end)), style = MaterialTheme.typography.labelLarge) },
            )
        }
    }
}

@Composable
private fun PriorityTasks(view: TodayView?) = HomeSection("Tâches prioritaires", NotebookRoute) {
    // La liste partagée suit les cases cochées ; la réponse du jour en donne l'ordre.
    val known = plannerState().tasks?.associateBy { it.id }
    val tasks = view?.tasks?.map { known?.get(it.id) ?: it }?.take(6)
    Arrival(tasks) { shown ->
        if (shown.isEmpty()) EmptyLine("Aucune tâche en cours.")
        else ItemGroup(shown, key = { it.id }) { task, place -> TaskRow(task, place) }
    }
}

@Composable
private fun MailsToReply(view: TodayView, zone: ZoneId) {
    val mails = view.mails.data ?: return
    HomeSection("Mails à répondre (${mails.toReplyTotal})", GmailRoute) {
        ItemGroup(mails.toReply) { mail, place -> MailRow(mail, place, zone) }
    }
}

@Composable
private fun UnreadMails(view: TodayView?, zone: ZoneId) {
    val known = view?.mails
    val total = known?.data?.unreadTotal?.takeIf { it > 0 }?.let { " ($it)" }.orEmpty()
    HomeSection("Mails non lus$total", GmailRoute) {
        Arrival(known) { mails ->
            when {
                !mails.ok -> EmptyLine(sectionError(mails.error), R.drawable.ic_info)
                mails.data?.messages.isNullOrEmpty() -> EmptyLine("Aucun mail non lu.")
                else -> ItemGroup(mails.data!!.messages.take(5), key = { it.id }) { mail, place -> MailRow(mail, place, zone) }
            }
        }
    }
}

@Composable
private fun MailRow(mail: MailSummary, place: Place, zone: ZoneId) {
    val navigator = LocalNavigator.current
    val reply = mail.reply?.let { replyDetails(it, zone) }
    PanelListItem(
        mail.subject?.ifBlank { null } ?: "(sans objet)",
        place = place,
        text = listOfNotNull(
            mail.fromName?.ifBlank { null } ?: mail.fromAddr,
            if (reply != null) reply.first.ifEmpty { mail.date?.let { fmtDayShort(it, zone) } } else mail.date?.let { fmtTime(it, zone) },
        ).joinToString(" • "),
        textColor = if (reply?.second == true) MaterialTheme.colorScheme.error else Color.Unspecified,
        leading = { ShapedIcon(if (reply != null) R.drawable.ic_reply else R.drawable.ic_mail) },
        onClick = { navigator.open(MailThreadRoute(mail.threadId ?: mail.id)) },
    )
}

/** Date limite et temps estimé d'une réponse ; vrai si elle presse. */
fun replyDetails(reply: MailReply, zone: ZoneId): Pair<String, Boolean> {
    val due = reply.dueDate?.let(::dateOf)?.let { relativeDue(it, zone) }
    return listOfNotNull(due?.label, reply.minutes?.let(::fmtDuration)).joinToString(" • ") to (due?.soon == true)
}
