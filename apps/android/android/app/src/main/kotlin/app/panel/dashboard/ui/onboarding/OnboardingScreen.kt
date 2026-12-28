package app.panel.dashboard.ui.onboarding

import androidx.activity.compose.BackHandler
import androidx.annotation.DrawableRes
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.LinearWavyProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import app.panel.dashboard.R
import app.panel.dashboard.data.model.OnboardingStep
import app.panel.dashboard.data.repo.Integrations
import app.panel.dashboard.data.model.School
import app.panel.dashboard.domain.OnboardingAction
import app.panel.dashboard.domain.StepStatus
import app.panel.dashboard.domain.nextStep
import app.panel.dashboard.domain.previousStep
import app.panel.dashboard.domain.resolveStep
import app.panel.dashboard.domain.stepStatus
import app.panel.dashboard.domain.visibleSteps
import app.panel.dashboard.ui.auth.EcoleDirecteForm
import app.panel.dashboard.ui.auth.FinePrint
import app.panel.dashboard.ui.auth.LogoutButton
import app.panel.dashboard.ui.auth.PanelLogo
import app.panel.dashboard.ui.auth.PronoteForm
import app.panel.dashboard.ui.auth.SchoolFormMode
import app.panel.dashboard.ui.auth.privacyText
import app.panel.dashboard.ui.components.ChoiceGroup
import app.panel.dashboard.ui.components.ItemGroup
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.LocalIntegrations
import app.panel.dashboard.ui.components.LocalUser
import app.panel.dashboard.ui.components.Notice
import app.panel.dashboard.ui.components.PanelListItem
import app.panel.dashboard.ui.components.SectionTitle
import app.panel.dashboard.ui.components.ShapedIcon
import app.panel.dashboard.ui.components.Tag
import app.panel.dashboard.ui.components.Tone
import app.panel.dashboard.ui.components.rememberQuickAction
import app.panel.dashboard.ui.settings.GoogleFeature
import app.panel.dashboard.ui.settings.GoogleFeatures
import app.panel.dashboard.ui.settings.Help
import app.panel.dashboard.ui.settings.HomePageField
import app.panel.dashboard.ui.settings.ThemeChoice
import app.panel.dashboard.ui.theme.page

/** Assistant de première connexion, plein écran. Chaque étape peut être passée. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun OnboardingScreen() {
    val container = LocalContainer.current
    val linked = LocalIntegrations.current
    val state = LocalUser.current.onboarding
    val visible = visibleSteps(linked)
    val step = resolveStep(state.step, visible)
    val previous = previousStep(visible, step)
    val next = nextStep(visible, step)
    val run = rememberQuickAction()
    fun send(action: OnboardingAction) = run { container.sendOnboarding(action) }

    BackHandler(previous != null) { previous?.let { send(OnboardingAction.GoTo(it)) } }
    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.page).safeDrawingPadding().imePadding()) {
        Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(start = 24.dp, end = if (next == null) 24.dp else 8.dp, top = 8.dp), Arrangement.spacedBy(16.dp), Alignment.CenterVertically) {
            LinearWavyProgressIndicator({ (visible.indexOf(step) + 1f) / visible.size }, Modifier.weight(1f))
            if (next != null) TextButton({ send(OnboardingAction.Dismiss) }) { Text("Quitter") }
        }
        val slide = MaterialTheme.motionScheme.defaultSpatialSpec<IntOffset>()
        AnimatedContent(
            step,
            Modifier.weight(1f).fillMaxWidth(),
            transitionSpec = {
                val direction = if (targetState > initialState) 1 else -1
                (slideInHorizontally(slide) { direction * it / 6 } + fadeIn()) togetherWith fadeOut()
            },
            label = "étape",
        ) { shown ->
            Box(Modifier.fillMaxSize(), Alignment.TopCenter) {
                Column(
                    Modifier.widthIn(max = 560.dp).verticalScroll(rememberScrollState()).padding(horizontal = 24.dp, vertical = 24.dp),
                    Arrangement.spacedBy(16.dp),
                ) {
                    if (shown == OnboardingStep.WELCOME) PanelLogo(Modifier.align(Alignment.CenterHorizontally))
                    Text(
                        titleOf(shown, linked),
                        Modifier.semantics { heading() },
                        style = MaterialTheme.typography.displaySmallEmphasized,
                    )
                    when (shown) {
                        OnboardingStep.WELCOME -> WelcomeStep()
                        OnboardingStep.SCHOOL -> SchoolStep()
                        OnboardingStep.GOOGLE -> GoogleStep()
                        OnboardingStep.PREFERENCES -> PreferencesStep()
                        OnboardingStep.TOUR -> TourStep()
                        OnboardingStep.DONE -> DoneStep()
                    }
                }
            }
        }
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
            if (previous != null) TextButton({ send(OnboardingAction.GoTo(previous)) }) { Text("Précédent") }
            else LogoutButton { run { container.session.logout() } }
            Spacer(Modifier.weight(1f))
            val done = stepStatus(step, state, linked, visible) == StepStatus.DONE
            // Une connexion pas encore faite se passe ; tout le reste se continue.
            val skippable = (step == OnboardingStep.SCHOOL || step == OnboardingStep.GOOGLE) && !done
            Button(
                {
                    send(
                        when {
                            next == null -> OnboardingAction.Complete
                            skippable -> OnboardingAction.Skip(step, next)
                            else -> OnboardingAction.Advance(step, next)
                        },
                    )
                },
            ) {
                Text(
                    when {
                        next == null -> "Terminer"
                        previous == null -> "Commencer"
                        skippable -> "Passer"
                        else -> "Suivant"
                    },
                )
            }
        }
    }
}

private fun schoolTitle(linked: Integrations): String {
    val ed = linked.config.edServerEnabled || linked.ecoleDirecte.linked
    val pronote = linked.config.pronoteEnabled || linked.pronote.linked
    return when {
        ed && pronote -> "École Directe ou Pronote"
        pronote -> "Pronote"
        else -> "École Directe"
    }
}

private fun titleOf(step: OnboardingStep, linked: Integrations) = when (step) {
    OnboardingStep.WELCOME -> "Bienvenue"
    OnboardingStep.SCHOOL -> schoolTitle(linked)
    OnboardingStep.GOOGLE -> "Google"
    OnboardingStep.PREFERENCES -> "Préférences"
    OnboardingStep.TOUR -> "En un coup d’œil"
    OnboardingStep.DONE -> "Terminé"
}

private class Point(@DrawableRes val icon: Int, val title: String, val text: String)

@Composable
private fun Points(points: List<Point>) = ItemGroup(points) { point, place ->
    PanelListItem(point.title, place = place, text = point.text, leading = { ShapedIcon(point.icon) })
}

@Composable
private fun Lead(text: String) = Text(text, style = MaterialTheme.typography.bodyLarge)

@Composable
private fun WelcomeStep() {
    val linked = LocalIntegrations.current
    Lead("Bonjour ${LocalUser.current.displayName}. Panel réunit en un seul endroit votre travail à faire et votre emploi du temps.")
    Points(
        listOf(
            Point(
                R.drawable.ic_menu_book,
                "Votre cahier de textes",
                "Les devoirs d’École Directe${if (linked.config.pronoteEnabled) " ou de Pronote" else ""} et vos tâches, côte à côte.",
            ),
            Point(R.drawable.ic_calendar_month, "Votre agenda", "Vos tâches placées dans vos créneaux libres."),
            Point(R.drawable.ic_mail, "Vos mails", "Un mail devient une tâche en un geste."),
        ),
    )
    Help("Chaque étape peut être passée, et la présentation se relance depuis les Paramètres.")
    FinePrint(privacyText("Ce que Panel fait de vos données est expliqué dans la ", "."))
}

@Composable
private fun SchoolStep() {
    val container = LocalContainer.current
    val linked = LocalIntegrations.current
    val user = LocalUser.current
    val ed = linked.ecoleDirecte
    val pronote = linked.pronote
    var chosen by rememberSaveable { mutableStateOf(School.ECOLE_DIRECTE) }
    val edAvailable = linked.config.edServerEnabled
    val pronoteAvailable = linked.config.pronoteEnabled
    val school = if (!edAvailable) School.PRONOTE else if (!pronoteAvailable) School.ECOLE_DIRECTE else chosen
    val reload: suspend () -> Unit = { container.integrations.reloadSchools(user.id) }

    fun account(name: String?) = name?.let { " ($it)" }.orEmpty()
    when {
        ed.linked && !ed.needsReauth -> Notice("École Directe est déjà rattaché${account(ed.displayName)}. Rien à faire ici.", tone = Tone.INFO, icon = R.drawable.ic_check_circle)
        pronote.linked && !pronote.needsReauth ->
            Notice("Pronote est déjà rattaché${account(pronote.displayName)}. Rien à faire ici.", tone = Tone.INFO, icon = R.drawable.ic_check_circle)
        !edAvailable && !pronoteAvailable ->
            Notice("Le rattachement d’École Directe n’est pas disponible sur cette instance. Le reste de Panel fonctionne normalement.", tone = Tone.INFO)
        else -> {
            Lead("Rattachez votre compte pour retrouver vos devoirs, vos notes et vos messages dans Panel.")
            if (edAvailable && pronoteAvailable) ChoiceGroup(School.entries.map { it to it.label }, chosen, { chosen = it })
            if (school == School.ECOLE_DIRECTE) {
                if (ed.linked) Notice("La connexion à École Directe a expiré : reconnectez-vous.")
                EcoleDirecteForm(SchoolFormMode.LINK, reload)
            } else {
                if (pronote.linked) Notice("La session Pronote a expiré : reconnectez-vous.")
                PronoteForm(reload, known = pronote)
            }
        }
    }
}

@Composable
private fun GoogleStep() {
    val google = LocalIntegrations.current.google
    Lead(
        if (google.gmailEnabled) {
            "Connectez Google pour planifier vos tâches dans vos créneaux libres et transformer un mail en tâche."
        } else {
            "Connectez Google pour planifier vos tâches dans vos créneaux libres."
        },
    )
    if (google.needsReauth) Notice("L’accès à Google a expiré ou a été révoqué : reconnectez-le.")
    GoogleFeatures(listOf(GoogleFeature.CALENDAR, GoogleFeature.GMAIL))
}

@Composable
private fun PreferencesStep() {
    SectionTitle("Thème")
    ThemeChoice()
    SectionTitle("Page d’accueil")
    HomePageField()
    Help("Le thème est propre à cet appareil. Tout se change plus tard dans les Paramètres.")
}

@Composable
private fun TourStep() = Points(
    listOf(
        Point(R.drawable.ic_add, "Ajoutez une tâche", "Le bouton + de l’accueil et du cahier de texte."),
        Point(R.drawable.ic_task_alt, "Cochez ce qui est fait", "Devoirs et tâches se cochent de la même façon, même hors ligne."),
        Point(R.drawable.ic_event_available, "Planifiez", "Ouvrez une tâche ou un contrôle : Panel propose des créneaux libres."),
        Point(R.drawable.ic_trending_up, "Simulez une note", "Dans Notes, ajoutez une note fictive et voyez votre moyenne changer."),
    ),
)

@Composable
private fun DoneStep() {
    val linked = LocalIntegrations.current
    val visible = visibleSteps(linked)
    val google = linked.google
    val rows = buildList {
        if (OnboardingStep.SCHOOL in visible) {
            val name = if (linked.ecoleDirecte.linked) "École Directe" else if (linked.pronote.linked) "Pronote" else schoolTitle(linked)
            add(Triple(name, R.drawable.ic_school, linked.ecoleDirecte.linked || linked.pronote.linked))
        }
        if (OnboardingStep.GOOGLE in visible) {
            add(Triple("Google Agenda", R.drawable.ic_calendar_month, google.features.calendar))
            if (google.gmailEnabled) add(Triple("Gmail", R.drawable.ic_mail, google.features.gmail))
        }
    }
    Lead("Tout est prêt. Voici où en sont vos connexions :")
    ItemGroup(rows) { (name, icon, connected), place ->
        PanelListItem(
            name,
            place = place,
            leading = { ShapedIcon(icon) },
            trailing = { Tag(if (connected) "Connecté" else "Non connecté") },
        )
    }
    Help("Les connexions se terminent quand vous voulez dans Plus › Paramètres › Connexions.")
}
