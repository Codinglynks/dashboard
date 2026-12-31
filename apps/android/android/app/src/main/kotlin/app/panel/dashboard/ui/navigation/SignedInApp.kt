package app.panel.dashboard.ui.navigation

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.Crossfade
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.adaptive.navigationsuite.NavigationSuiteItem
import androidx.compose.material3.adaptive.navigationsuite.NavigationSuiteScaffold
import androidx.compose.material3.adaptive.navigationsuite.rememberNavigationSuiteScaffoldState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.LifecycleStartEffect
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import androidx.navigation.NavBackStackEntry
import androidx.navigation.NavDestination
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.toRoute
import app.panel.dashboard.R
import app.panel.dashboard.data.offline.warmUp
import app.panel.dashboard.data.repo.Integrations
import app.panel.dashboard.data.repo.quietly
import app.panel.dashboard.domain.fmtDateTime
import app.panel.dashboard.ui.admin.AdminScreen
import app.panel.dashboard.ui.admin.AdminSectionScreen
import app.panel.dashboard.ui.agenda.AgendaScreen
import app.panel.dashboard.ui.auth.LocalDeviceKey
import app.panel.dashboard.ui.components.Appear
import app.panel.dashboard.ui.components.LoadingBox
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.LocalGrades
import app.panel.dashboard.ui.components.LocalIntegrations
import app.panel.dashboard.ui.components.LocalSnackbar
import app.panel.dashboard.ui.components.LocalUser
import app.panel.dashboard.ui.components.PanelIcon
import app.panel.dashboard.ui.components.SessionScope
import app.panel.dashboard.ui.components.plannerState
import app.panel.dashboard.ui.components.rememberLoader
import app.panel.dashboard.ui.grades.GradesScreen
import app.panel.dashboard.ui.home.HomeScreen
import app.panel.dashboard.ui.mail.GmailScreen
import app.panel.dashboard.ui.mail.LocalMailEdits
import app.panel.dashboard.ui.mail.MailComposeScreen
import app.panel.dashboard.ui.mail.MailEdits
import app.panel.dashboard.ui.mail.MailThreadScreen
import app.panel.dashboard.ui.mail.SchoolComposeScreen
import app.panel.dashboard.ui.mail.SchoolMessageScreen
import app.panel.dashboard.ui.mail.SchoolMessagesScreen
import app.panel.dashboard.ui.more.DocumentsScreen
import app.panel.dashboard.ui.more.MoreScreen
import app.panel.dashboard.ui.more.SchoolLifeScreen
import app.panel.dashboard.ui.notebook.HomeworkScreen
import app.panel.dashboard.ui.notebook.NotebookScreen
import app.panel.dashboard.ui.onboarding.OnboardingScreen
import app.panel.dashboard.ui.settings.SettingsScreen
import app.panel.dashboard.ui.settings.SettingsSectionScreen
import app.panel.dashboard.ui.startup.PatchNotesScreen
import app.panel.dashboard.ui.startup.StartupHost
import app.panel.dashboard.ui.tasks.LocalTaskActions
import app.panel.dashboard.ui.tasks.TaskActionHost
import app.panel.dashboard.ui.tasks.TaskActions
import app.panel.dashboard.ui.theme.page
import java.time.Instant
import kotlin.reflect.KClass
import kotlinx.coroutines.launch

/** Application connectée : comptes reliés, puis barre d'onglets et pages. */
@Composable
fun SignedInApp(request: PageRequest) {
    val container = LocalContainer.current
    val user = LocalUser.current
    val known by container.integrations.state.collectAsStateWithLifecycle()
    LaunchedEffect(user.id) {
        container.integrations.load(user.id)
        container.push.sync(user.id)
    }
    val linked = known
    if (linked == null) {
        Box(Modifier.fillMaxSize(), Alignment.Center) { LoadingBox() }
        return
    }
    // Préchargement pour le hors-ligne, tant que l'application est à l'écran.
    val lifecycle = LocalLifecycleOwner.current
    LaunchedEffect(user.id, linked.schoolReady, linked.school.selectedStudentId) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) { container.warmUp(user.id) }
    }
    CompositionLocalProvider(LocalIntegrations provides linked) {
        if (user.onboarding.isPending) return@CompositionLocalProvider Appear { SessionScope { WithSnackbar { OnboardingScreen() } } }
        // Autre élève ou autre école : toutes les pages repartent de zéro.
        key(linked.source, linked.school.selectedStudentId) {
            Appear { SessionScope { StartupHost { StudentApp(linked, request) } } }
        }
    }
}

/** Messages en bas de l'écran, hors de la barre d'onglets. */
@Composable
private fun WithSnackbar(content: @Composable () -> Unit) = Box(Modifier.fillMaxSize()) {
    content()
    SnackbarHost(LocalSnackbar.current, Modifier.align(Alignment.BottomCenter).safeDrawingPadding().padding(bottom = 64.dp))
}

@Composable
private fun StudentApp(linked: Integrations, request: PageRequest) {
    val container = LocalContainer.current
    val user = LocalUser.current
    // Avant le premier affichage : aucun devoir de l'élève précédent n'est entrevu.
    val planner = remember { container.planner.apply { forgetHomework() } }
    val ready = linked.schoolReady
    LaunchedEffect(ready) {
        launch { quietly { planner.loadZone() } }
        launch {
            quietly { planner.loadTasks() }
            planner.syncRevisions()
        }
        if (ready) launch { quietly { planner.loadHomework() } }
    }
    val grades = if (linked.school.linked) rememberLoader("grades", ready) { container.school.grades() } else null
    val controller = rememberNavController()
    val navigator = remember(controller) { Navigator(controller) }
    val actions = remember { TaskActions() }
    val mailEdits = remember { MailEdits() }
    CompositionLocalProvider(
        LocalNavigator provides navigator,
        LocalTaskActions provides actions,
        LocalGrades provides grades,
        LocalMailEdits provides mailEdits,
    ) {
        // Page d'accueil choisie au démarrage : la changer dans les réglages vaut pour la prochaine ouverture.
        val start = remember { homeRoute(user.homePage, linked) }
        val shift = with(LocalDensity.current) { PageShift.roundToPx() }
        val motion = PageMotion(controller, tabsFor(linked).map { it.route::class }, shift)
        AppScaffold(linked, controller, navigator) {
            NavHost(
                controller,
                startDestination = start,
                modifier = Modifier.fillMaxSize().overflowSides(),
                enterTransition = { motion.enter(initialState, targetState) },
                exitTransition = { motion.exit(initialState, targetState) },
                popEnterTransition = { motion.popEnter(initialState, targetState) },
                popExitTransition = { motion.popExit(initialState, targetState) },
                predictivePopEnterTransition = { motion.gestureEnter(initialState, targetState) },
                predictivePopExitTransition = { motion.gestureExit(initialState, targetState) },
            ) { pages() }
        }
        TaskActionHost(actions)
        AdminVisit(controller)
        LaunchedEffect(request.url) {
            val url = request.url ?: return@LaunchedEffect
            request.url = null
            routeOf(url)?.let(navigator::openPage)
        }
    }
    LifecycleResumeEffect(Unit) {
        val refresh = container.scope.launch {
            quietly { planner.loadTasks() }
            planner.syncRevisions()
        }
        onPauseOrDispose { refresh.cancel() }
    }
}

/** Panel Admin à l'écran, quelle que soit la rubrique : l'appareil de confiance l'ouvre à l'arrivée et le referme au départ. */
@Composable
private fun AdminVisit(controller: NavHostController) {
    val entry by controller.currentBackStackEntryAsState()
    val destination = entry?.destination ?: return
    if (!destination.isAny(listOf(AdminRoute::class, AdminSectionRoute::class))) return
    val key = LocalDeviceKey.current
    DisposableEffect(key) { onDispose { key.onLeave() } }
    LifecycleStartEffect(key) {
        key.onShow()
        onStopOrDispose { key.onHide() }
    }
}

private inline fun <reified T : Any> NavGraphBuilder.page(noinline content: @Composable (NavBackStackEntry) -> Unit) =
    composable<T> {
        Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.page).padding(horizontal = PageShift)) { content(it) }
    }

private fun NavGraphBuilder.pages() {
    page<HomeRoute> { HomeScreen() }
    page<NotebookRoute> { NotebookScreen() }
    page<AgendaRoute> { AgendaScreen() }
    page<GradesRoute> { GradesScreen() }
    page<HomeworkRoute> { HomeworkScreen(it.toRoute()) }
    page<MessagesRoute> { SchoolMessagesScreen() }
    page<SchoolMessageRoute> { SchoolMessageScreen(it.toRoute()) }
    page<SchoolComposeRoute> { SchoolComposeScreen(it.toRoute()) }
    page<GmailRoute> {
        // Avec une école, Gmail s'ouvre depuis « Plus » ; sans elle, il a son onglet.
        val navigator = LocalNavigator.current
        GmailScreen(onBack = navigator::back.takeIf { LocalIntegrations.current.school.linked })
    }
    page<MailThreadRoute> { MailThreadScreen(it.toRoute()) }
    page<MailComposeRoute> { MailComposeScreen(it.toRoute()) }
    page<MoreRoute> { MoreScreen() }
    page<SchoolLifeRoute> { SchoolLifeScreen() }
    page<DocumentsRoute> { DocumentsScreen() }
    page<SettingsRoute> { SettingsScreen() }
    page<SettingsSectionRoute> { SettingsSectionScreen(it.toRoute()) }
    page<PatchNotesRoute> { PatchNotesScreen() }
    page<AdminRoute> { AdminScreen() }
    page<AdminSectionRoute> { AdminSectionScreen(it.toRoute()) }
}

private val TOP_LEVEL: List<KClass<out Any>> = Tab.entries.map { it.route::class } + MessagesRoute::class

private fun NavDestination?.isAny(routes: List<KClass<out Any>>) = this == null || routes.any { hasRoute(it) }

@Composable
private fun AppScaffold(
    linked: Integrations,
    controller: NavHostController,
    navigator: Navigator,
    content: @Composable () -> Unit,
) {
    val entry by controller.currentBackStackEntryAsState()
    val destination = entry?.destination
    val tabs = tabsFor(linked)
    val state = rememberNavigationSuiteScaffoldState()
    // Dans un message ou un devoir, toute la hauteur va à la lecture.
    val atTop = destination.isAny(TOP_LEVEL)
    LaunchedEffect(atTop) { if (atTop) state.show() else state.hide() }
    // Une page ouverte par-dessus laisse son onglet allumé pendant que la barre s'en va.
    var lastTab by remember { mutableStateOf(Tab.HOME) }
    val current = when {
        destination == null || !atTop -> lastTab
        else -> tabs.find { destination.hasRoute(it.route::class) } ?: Tab.MORE
    }
    SideEffect { lastTab = current }
    val snackbar = LocalSnackbar.current
    NavigationSuiteScaffold(
        navigationItems = {
            tabs.forEach { tab ->
                NavigationSuiteItem(
                    selected = tab == current,
                    onClick = {
                        // Deuxième toucher : retour en haut de la pile de l'onglet.
                        if (tab == current && !atTop) navigator.back() else navigator.openTab(tab.route)
                    },
                    icon = { Crossfade(tab == current, label = "onglet") { PanelIcon(if (it) tab.selectedIcon else tab.icon) } },
                    label = { Text(tab.label) },
                )
            }
        },
        state = state,
        // Même fond que les pages : rien ne clignote entre deux.
        containerColor = MaterialTheme.colorScheme.page,
    ) {
        Column(Modifier.fillMaxSize()) {
            Box(Modifier.weight(1f)) {
                content()
                SnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter))
            }
            OfflineBar()
        }
    }
}

/** Données de l'appareil affichées : depuis quand, et ce qui attend d'être envoyé. */
@Composable
private fun OfflineBar() {
    val container = LocalContainer.current
    val offline by container.connectivity.state.collectAsStateWithLifecycle()
    val pending by container.outbox.state.collectAsStateWithLifecycle()
    val zone = plannerState().zone
    AnimatedVisibility(offline.offline) {
        Surface(color = MaterialTheme.colorScheme.inverseSurface, contentColor = MaterialTheme.colorScheme.inverseOnSurface) {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp).semantics { liveRegion = LiveRegionMode.Polite },
                Arrangement.spacedBy(12.dp),
                Alignment.CenterVertically,
            ) {
                PanelIcon(R.drawable.ic_cloud_off, modifier = Modifier.size(20.dp))
                val details = listOfNotNull(
                    offline.savedAt?.let { "données du ${fmtDateTime(Instant.ofEpochMilli(it).toString(), zone)}" },
                    pending.count.takeIf { it > 0 }?.let { "$it modification${if (it > 1) "s" else ""} en attente d’envoi" },
                )
                Text((listOf("Hors ligne") + details).joinToString(" · "), style = MaterialTheme.typography.labelLarge)
            }
        }
    }
}
