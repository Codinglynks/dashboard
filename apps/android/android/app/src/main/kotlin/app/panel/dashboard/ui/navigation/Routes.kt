package app.panel.dashboard.ui.navigation

import androidx.annotation.DrawableRes
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavHostController
import app.panel.dashboard.R
import app.panel.dashboard.data.repo.Integrations
import kotlinx.serialization.Serializable

@Serializable data object HomeRoute

@Serializable data object NotebookRoute

@Serializable data object AgendaRoute

@Serializable data object GradesRoute

@Serializable data object MessagesRoute

@Serializable data object GmailRoute

@Serializable data object MoreRoute

/** Devoir ou contenu de séance ; `date` : AAAA-MM-JJ. */
@Serializable data class HomeworkRoute(val date: String, val id: Long)

/** Message de l'école ; `folder` : dossier d'où il est ouvert. */
@Serializable data class SchoolMessageRoute(val id: Long, val folder: String = "received", val sent: Boolean = false)

/** Nouveau message, ou réponse à une personne. */
@Serializable data class SchoolComposeRoute(
    val subject: String = "",
    val toId: Long = 0,
    val toRole: String = "",
    val isReply: Boolean = false,
)

@Serializable data class MailThreadRoute(val id: String, val label: String = "INBOX")

/** Nouveau mail, ou réponse au message `replyTo`. */
@Serializable data class MailComposeRoute(val to: String = "", val subject: String = "", val replyTo: String? = null)

@Serializable data object SchoolLifeRoute

@Serializable data object DocumentsRoute

@Serializable data object SettingsRoute

@Serializable data class SettingsSectionRoute(val section: String)

@Serializable data object PatchNotesRoute

@Serializable data object AdminRoute

@Serializable data class AdminSectionRoute(val section: String)

/** Onglets : mêmes règles que la barre du site sur mobile (apps/web/src/panel/mobile/navigation.ts). */
enum class Tab(val label: String, val route: Any, @DrawableRes val icon: Int, @DrawableRes val selectedIcon: Int) {
    HOME("Accueil", HomeRoute, R.drawable.ic_home, R.drawable.ic_home_filled),
    NOTEBOOK("Cahier", NotebookRoute, R.drawable.ic_menu_book, R.drawable.ic_menu_book_filled),
    AGENDA("Agenda", AgendaRoute, R.drawable.ic_calendar_month, R.drawable.ic_calendar_month_filled),
    GRADES("Notes", GradesRoute, R.drawable.ic_leaderboard, R.drawable.ic_leaderboard_filled),
    MAIL("Mail", GmailRoute, R.drawable.ic_mail, R.drawable.ic_mail_filled),
    MORE("Plus", MoreRoute, R.drawable.ic_more_horiz, R.drawable.ic_more_horiz),
}

val Integrations.gmailAvailable get() = google.enabled && google.gmailEnabled

fun tabsFor(linked: Integrations): List<Tab> = buildList {
    add(Tab.HOME)
    add(Tab.NOTEBOOK)
    add(Tab.AGENDA)
    if (linked.school.linked) add(Tab.GRADES) else if (linked.gmailAvailable) add(Tab.MAIL)
    add(Tab.MORE)
}

/** Page choisie pour l'ouverture, si elle est disponible (resolveHomePage de packages/shared). */
fun homeRoute(page: String, linked: Integrations): Any = when (page) {
    "homeworks" -> NotebookRoute
    "agenda" -> AgendaRoute
    "grades" -> if (linked.school.linked) GradesRoute else HomeRoute
    "messaging" -> if (linked.school.linked) MessagesRoute else HomeRoute
    "gmail" -> if (linked.google.hasGmail && linked.google.linked) GmailRoute else HomeRoute
    else -> HomeRoute
}

/** Page d'une alerte : `/app/-/<page>[/<section>]`. */
fun routeOf(url: String): Any? {
    val parts = url.substringBefore('#').substringBefore('?').trim('/').split('/')
    if (parts.firstOrNull() != "app" || parts.size < 3) return null
    return when (parts[2]) {
        "dashboard" -> HomeRoute
        "homeworks", "tasks" -> NotebookRoute
        "agenda", "timetable" -> AgendaRoute
        "grades" -> GradesRoute
        "messaging" -> MessagesRoute
        "gmail" -> GmailRoute
        "account" -> SettingsSectionRoute("compte")
        "more" -> MoreRoute
        "settings" -> parts.getOrNull(3)?.let(::SettingsSectionRoute) ?: SettingsRoute
        "admin" -> parts.getOrNull(3)?.let(::AdminSectionRoute) ?: AdminRoute
        else -> null
    }
}

class Navigator(private val controller: NavHostController) {
    fun open(route: Any) = controller.navigate(route) { launchSingleTop = true }

    /** Onglet : son état est gardé d'une visite à l'autre. */
    fun openTab(route: Any) = controller.navigate(route) {
        popUpTo(controller.graph.findStartDestination().id) { saveState = true }
        launchSingleTop = true
        restoreState = true
    }

    fun back() {
        controller.popBackStack()
    }

    fun openPage(route: Any) = if (Tab.entries.any { it.route == route }) openTab(route) else open(route)
}

val LocalNavigator = staticCompositionLocalOf<Navigator> { error("Navigator absent") }
