package app.panel.dashboard.ui.settings

import android.Manifest
import android.app.Activity
import android.os.Build
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts.RequestPermission
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.FilterChip
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.panel.dashboard.BuildConfig
import app.panel.dashboard.NotificationAccess
import app.panel.dashboard.R
import app.panel.dashboard.ThemeSetting
import app.panel.dashboard.data.ThemeMode
import app.panel.dashboard.data.api.ApiException
import app.panel.dashboard.data.api.PanelJson
import app.panel.dashboard.data.model.Ok
import app.panel.dashboard.data.model.PushSettings
import app.panel.dashboard.data.model.PushStatus
import app.panel.dashboard.data.model.TimeRange
import app.panel.dashboard.data.model.TimeSettings
import app.panel.dashboard.data.repo.Integrations
import app.panel.dashboard.data.repo.quietly
import app.panel.dashboard.domain.OnboardingAction
import app.panel.dashboard.domain.fmtDuration
import app.panel.dashboard.domain.zoneOf
import app.panel.dashboard.push.PushState
import app.panel.dashboard.ui.components.ChoiceGroup
import app.panel.dashboard.ui.components.DropdownField
import app.panel.dashboard.ui.components.FormError
import app.panel.dashboard.ui.components.ItemGroup
import app.panel.dashboard.ui.components.LoaderContent
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.LocalIntegrations
import app.panel.dashboard.ui.components.LocalNotify
import app.panel.dashboard.ui.components.LocalUser
import app.panel.dashboard.ui.components.Notice
import app.panel.dashboard.ui.components.PanelIcon
import app.panel.dashboard.ui.components.PanelListItem
import app.panel.dashboard.ui.components.Place
import app.panel.dashboard.ui.components.SecondaryButton
import app.panel.dashboard.ui.components.SectionTitle
import app.panel.dashboard.ui.components.ShapedIcon
import app.panel.dashboard.ui.components.Stepper
import app.panel.dashboard.ui.components.SubmitButton
import app.panel.dashboard.ui.components.SwitchItem
import app.panel.dashboard.ui.components.TimeField
import app.panel.dashboard.ui.components.Tone
import app.panel.dashboard.ui.components.openWeb
import app.panel.dashboard.ui.components.rememberAction
import app.panel.dashboard.ui.components.rememberLoader
import app.panel.dashboard.ui.components.rememberQuickAction
import app.panel.dashboard.ui.onboarding.sendOnboarding
import java.time.LocalTime
import java.time.format.DateTimeParseException
import kotlinx.coroutines.delay
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** Explication sous un réglage. */
@Composable
fun Help(text: String) = Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)

// --- Affichage ---

@Composable
fun ThemeChoice() {
    val preferences = LocalContainer.current.preferences
    val context = LocalContext.current
    val display by preferences.display.collectAsStateWithLifecycle()
    ChoiceGroup(ThemeMode.entries.map { it to it.label }, display.theme, { mode ->
        preferences.updateDisplay { it.copy(theme = mode) }
        ThemeSetting.set(context, mode.id)
    })
}

@Composable
fun DisplaySettingsSection() {
    val preferences = LocalContainer.current.preferences
    val display by preferences.display.collectAsStateWithLifecycle()
    SectionTitle("Thème")
    ThemeChoice()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        SwitchItem(
            "Couleurs de votre fond d’écran",
            display.dynamicColor,
            { checked -> preferences.updateDisplay { it.copy(dynamicColor = checked) } },
            text = "Material You. Désactivé : les couleurs de Panel.",
            leading = { ShapedIcon(R.drawable.ic_palette) },
        )
    }
    Help("La taille du texte, le contraste et les animations suivent les réglages d’Android. Ces choix sont propres à cet appareil.")
}

// --- Général ---

private val HOME_PAGES = listOf(
    "dashboard" to "Tableau de bord",
    "homeworks" to "Cahier de texte",
    "agenda" to "Agenda",
    "grades" to "Notes",
    "messaging" to "Messagerie",
    "gmail" to "Gmail",
)

/** Notes et Messagerie demandent une école, Gmail demande Google. */
private fun homePages(linked: Integrations) = HOME_PAGES.filter { (page) ->
    when (page) {
        "grades", "messaging" -> linked.school.linked
        "gmail" -> linked.google.hasGmail
        else -> true
    }
}

@Composable
fun HomePageField() {
    val container = LocalContainer.current
    val user = LocalUser.current
    val run = rememberQuickAction()
    val pages = homePages(LocalIntegrations.current)
    DropdownField("Page d’accueil", pages, user.homePage.takeIf { page -> pages.any { it.first == page } } ?: "dashboard", { page ->
        run {
            container.api.patch<Ok>("/api/account/preferences", buildJsonObject { put("homePage", page) })
            container.session.updateUser { it.copy(homePage = page) }
        }
    })
}

@Composable
fun GeneralSection() {
    val container = LocalContainer.current
    val user = LocalUser.current
    val run = rememberQuickAction()
    val display by container.preferences.display.collectAsStateWithLifecycle()
    HomePageField()

    SectionTitle("Notes")
    SwitchItem(
        "Tous les barèmes sur 20",
        display.uniformScale,
        { checked -> container.preferences.updateDisplay { it.copy(uniformScale = checked) } },
        text = "Une note sur 10 s’affiche ramenée à 20.",
        leading = { ShapedIcon(R.drawable.ic_percent) },
    )
    var goal by remember { mutableIntStateOf(user.goalMaxGrade.toInt()) }
    LaunchedEffect(goal) {
        if (goal == user.goalMaxGrade.toInt()) return@LaunchedEffect
        // Plusieurs touchers de suite : seule la dernière valeur est enregistrée.
        delay(600)
        val value = goal
        run {
            container.api.patch<Ok>("/api/account/preferences", buildJsonObject { put("goalMaxGrade", value) })
            container.session.updateUser { it.copy(goalMaxGrade = value.toDouble()) }
        }
    }
    Stepper("Répartir un objectif au-dessus de", goal, { goal = it }, 1..20)
    Help("Note sur 20. Si l’objectif est aussi haut, il est réparti sur plusieurs contrôles seulement quand un seul ne suffit pas.")

    SectionTitle("Présentation")
    PanelListItem(
        "Revoir la présentation de Panel",
        text = "Bienvenue, connexions et préférences, depuis le début.",
        leading = { ShapedIcon(R.drawable.ic_auto_awesome) },
        onClick = { run { container.sendOnboarding(OnboardingAction.Restart) } },
    )
}

// --- Notifications ---

private class PushKind(
    val label: String,
    val help: String,
    val icon: Int,
    val key: String,
    val read: (PushSettings) -> Boolean,
    val write: (PushSettings, Boolean) -> PushSettings,
)

private val GRADES = PushKind("Nouvelles notes", "Matière et intitulé sont affichés, jamais la note.", R.drawable.ic_leaderboard, "grades", { it.grades }, { s, on -> s.copy(grades = on) })
private val HOMEWORK = PushKind(
    "Nouveaux devoirs",
    "Devoirs et contrôles ajoutés au cahier de textes, avec la matière et l’échéance.",
    R.drawable.ic_menu_book, "homework", { it.homework }, { s, on -> s.copy(homework = on) },
)
private val MAILS = PushKind(
    "Nouveaux mails",
    "Mails non lus de la boîte de réception Gmail, sans les promotions, les réseaux sociaux et les forums.",
    R.drawable.ic_mail, "mails", { it.mails }, { s, on -> s.copy(mails = on) },
)
private val REMINDER = PushKind(
    "Rappel du soir",
    "Contrôles, devoirs et tâches à faire pour le lendemain. Envoyé à partir de 18 h, seulement s’il y a quelque chose à rappeler.",
    R.drawable.ic_schedule, "reminder", { it.reminder }, { s, on -> s.copy(reminder = on) },
)

@Composable
fun NotificationsSection() {
    val container = LocalContainer.current
    val linked = LocalIntegrations.current
    val status = rememberLoader("push") { container.api.get<PushStatus>("/api/push") }
    val run = rememberQuickAction()
    val notify = LocalNotify.current
    DeviceAlerts()
    SectionTitle("Alertes")
    LoaderContent(status) { data ->
        val kinds = listOfNotNull(
            GRADES.takeIf { linked.ecoleDirecte.linked },
            HOMEWORK.takeIf { linked.ecoleDirecte.linked },
            MAILS.takeIf { linked.google.features.gmail },
            REMINDER,
        )
        ItemGroup(kinds) { kind, place ->
            SwitchItem(
                kind.label,
                kind.read(data.settings),
                { on ->
                    status.data = data.copy(settings = kind.write(data.settings, on))
                    run {
                        try {
                            container.api.patch<Ok>("/api/push/settings", buildJsonObject { put(kind.key, on) })
                        } catch (error: ApiException) {
                            status.data = data
                            throw error
                        }
                    }
                },
                place = place,
                text = kind.help,
                leading = { ShapedIcon(kind.icon) },
            )
        }
    }
    SecondaryButton(
        "Envoyer une notification d’essai",
        {
            run {
                container.api.post<Ok>("/api/push/test")
                notify("Notification envoyée.")
            }
        },
        icon = R.drawable.ic_notifications,
    )
    Help(
        "Ces choix valent pour tous vos appareils. Les alertes peuvent arriver avec un peu de retard : Panel vérifie vos comptes à " +
            "intervalles réguliers.",
    )
}

/** Abonnement de cet appareil, avec l'autorisation d'Android demandée au bon moment. */
@Composable
private fun DeviceAlerts() {
    val container = LocalContainer.current
    val user = LocalUser.current
    val context = LocalContext.current
    val activity = LocalActivity.current
    var state by remember { mutableStateOf<PushState?>(null) }
    val action = rememberAction()
    LifecycleResumeEffect(Unit) {
        // Retour des réglages d'Android : l'autorisation a pu changer.
        action.run { state = container.push.state() }
        onPauseOrDispose { }
    }
    fun subscribe() = action.run {
        container.push.enable(user.id)
        state = PushState.ON
        // Confirme sur l'appareil que tout fonctionne.
        quietly { container.api.post<Ok>("/api/push/test") }
    }
    val permission = rememberLauncherForActivityResult(RequestPermission()) { granted ->
        if (granted) subscribe() else state = if (canAsk(activity)) PushState.OFF else PushState.BLOCKED
    }
    SwitchItem(
        "Activer les notifications sur cet appareil",
        state == PushState.ON,
        { on ->
            when {
                !on -> action.run {
                    container.push.disable()
                    state = PushState.OFF
                }
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !NotificationAccess.granted(context) ->
                    permission.launch(Manifest.permission.POST_NOTIFICATIONS)
                else -> subscribe()
            }
        },
        enabled = !action.busy && (state == PushState.ON || state == PushState.OFF),
        leading = { ShapedIcon(R.drawable.ic_notifications) },
    )
    FormError(action.error)
    when (state) {
        PushState.UNSUPPORTED -> Notice("Les notifications ne sont pas disponibles dans cette version de l’application ou sur cette instance de Panel.", tone = Tone.INFO)
        PushState.BLOCKED -> Notice(
            "Les notifications de Panel sont bloquées par Android.",
            action = "Réglages",
            onAction = { NotificationAccess.openSettings(context) },
        )
        else -> Unit
    }
}

private fun canAsk(activity: Activity?) = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
    activity?.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS) == true

// --- Temps libre ---

private val ZONES = listOf(
    "Europe/Paris", "Europe/Brussels", "Europe/Zurich", "Europe/London", "America/Montreal", "America/New_York", "Africa/Casablanca",
    "Indian/Reunion", "Pacific/Noumea", "UTC",
)

/** 0 = dimanche, comme dans l'API. */
private val DAYS = listOf(1 to "Lun", 2 to "Mar", 3 to "Mer", 4 to "Jeu", 5 to "Ven", 6 to "Sam", 0 to "Dim")
private const val MAX_BREAKS = 6

private fun timeOf(text: String): LocalTime = try {
    LocalTime.parse(text)
} catch (_: DateTimeParseException) {
    LocalTime.MIDNIGHT
}

private fun LocalTime.text() = toString().take(5)

@Composable
fun TimeRulesSection() {
    val container = LocalContainer.current
    val loader = rememberLoader("time-settings") { container.api.get<TimeSettings>("/api/settings") }
    LoaderContent(loader) { saved -> TimeRulesForm(saved) }
}

@Composable
private fun TimeRulesForm(saved: TimeSettings) {
    val container = LocalContainer.current
    val notify = LocalNotify.current
    val action = rememberAction()
    var rules by remember(saved) { mutableStateOf(saved) }

    Help("Ces règles servent à calculer vos créneaux libres (agenda, planification des tâches).")
    DropdownField("Fuseau horaire", (ZONES + saved.timezone).distinct().map { it to it }, rules.timezone, { rules = rules.copy(timezone = it) })
    TimeRow("Début de journée", "Fin de journée", TimeRange(rules.dayStart, rules.dayEnd), { rules = rules.copy(dayStart = it.start, dayEnd = it.end) })
    Stepper("Créneau minimum", rules.minSlotMinutes, { rules = rules.copy(minSlotMinutes = it) }, 10..240, step = 5, format = ::fmtDuration)
    Stepper("Temps de trajet", rules.travelMinutes, { rules = rules.copy(travelMinutes = it) }, 0..240, step = 5, format = ::fmtDuration)
    Help("Prévu quand un événement de Google Agenda a lieu à un autre endroit. 0 pour ne prévoir aucun trajet.")

    SwitchItem(
        "Retirer l’heure du déjeuner",
        rules.lunchEnabled,
        { rules = rules.copy(lunchEnabled = it) },
        leading = { ShapedIcon(R.drawable.ic_coffee) },
    )
    if (rules.lunchEnabled) {
        TimeRow("Début du déjeuner", "Fin du déjeuner", TimeRange(rules.lunchStart, rules.lunchEnd), {
            rules = rules.copy(lunchStart = it.start, lunchEnd = it.end)
        })
    }

    SectionTitle(
        "Autres pauses",
        action = "Ajouter".takeIf { rules.breaks.size < MAX_BREAKS },
        onAction = { rules = rules.copy(breaks = rules.breaks + TimeRange("12:00", "13:00")) },
    )
    rules.breaks.forEachIndexed { index, pause ->
        TimeRow(
            "Début", "Fin", pause,
            { next -> rules = rules.copy(breaks = rules.breaks.mapIndexed { i, old -> if (i == index) next else old }) },
            onRemove = { rules = rules.copy(breaks = rules.breaks.filterIndexed { i, _ -> i != index }) },
        )
    }
    if (rules.breaks.isEmpty()) Help("Aucune autre pause.")

    SectionTitle("Jours sans créneau libre")
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        DAYS.forEach { (day, name) ->
            val excluded = day in rules.excludedDays
            FilterChip(
                excluded,
                { rules = rules.copy(excludedDays = if (excluded) rules.excludedDays - day else rules.excludedDays + day) },
                { Text(name) },
                leadingIcon = if (excluded) ({ PanelIcon(R.drawable.ic_check) }) else null,
            )
        }
    }
    FormError(action.error)
    SubmitButton(
        "Enregistrer les règles",
        {
            action.run {
                container.api.put<Ok>("/api/settings", PanelJson.encodeToJsonElement(TimeSettings.serializer(), rules))
                container.planner.setZone(zoneOf(rules.timezone))
                notify("Règles enregistrées : les créneaux libres sont recalculés.")
            }
        },
        Modifier.fillMaxWidth(),
        busy = action.busy,
        enabled = rules != saved,
    )
}

@Composable
private fun TimeRow(from: String, to: String, range: TimeRange, onChange: (TimeRange) -> Unit, onRemove: (() -> Unit)? = null) = Row(
    Modifier.fillMaxWidth(),
    Arrangement.spacedBy(8.dp),
    Alignment.CenterVertically,
) {
    TimeField(from, timeOf(range.start), { onChange(range.copy(start = it.text())) }, Modifier.weight(1f))
    TimeField(to, timeOf(range.end), { onChange(range.copy(end = it.text())) }, Modifier.weight(1f))
    if (onRemove != null) IconButton(onRemove) { PanelIcon(R.drawable.ic_delete, "Retirer cette pause") }
}

// --- À propos ---

private const val EDP_REPOSITORY = "https://github.com/Magic-Fish-Labs/Ecole-Directe-Plus"
private const val APACHE = "https://www.apache.org/licenses/LICENSE-2.0"

@Composable
fun AboutSection() {
    val context = LocalContext.current
    var licence by rememberSaveable { mutableStateOf(false) }
    PanelListItem("Panel pour Android", text = "Version ${BuildConfig.VERSION_NAME}", leading = { ShapedIcon(R.drawable.ic_panel) })
    Text(
        "Panel regroupe vos tâches, votre agenda Google, vos mails et vos données École Directe. Service non affilié à Aplim " +
            "(éditeur d’École Directe).",
        style = MaterialTheme.typography.bodyLarge,
    )
    SectionTitle("Licences")
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        PanelListItem(
            "Ecole Directe Plus",
            place = Place(0, 2),
            text = "Calcul des moyennes. Licence MIT, Copyright (c) 2024 Magic-Fish",
            leading = { ShapedIcon(R.drawable.ic_functions) },
            trailing = { PanelIcon(if (licence) R.drawable.ic_expand_less else R.drawable.ic_expand_more) },
            onClick = { licence = !licence },
        )
        PanelListItem(
            "Material Symbols, Jetpack Compose, OkHttp",
            place = Place(1, 2),
            text = "Licence Apache 2.0",
            leading = { ShapedIcon(R.drawable.ic_description) },
            trailing = { PanelIcon(R.drawable.ic_open_in_new) },
            onClick = { context.openWeb(APACHE) },
        )
    }
    if (licence) {
        val resources = LocalResources.current
        val text = remember(resources) { resources.openRawResource(R.raw.licence_ecole_directe_plus).bufferedReader().use { it.readText() } }
        // Paragraphes sans les retours à la ligne du fichier, lisibles sur un téléphone.
        Help(text.trim().split(Regex("\\n\\s*\\n")).joinToString("\n\n") { it.replace(Regex("\\s*\\n\\s*"), " ") })
        SecondaryButton("Voir le dépôt", { context.openWeb(EDP_REPOSITORY) }, icon = R.drawable.ic_open_in_new)
    }
}
