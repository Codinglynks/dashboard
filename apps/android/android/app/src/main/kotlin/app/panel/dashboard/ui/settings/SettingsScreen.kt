package app.panel.dashboard.ui.settings

import android.content.Intent
import androidx.annotation.DrawableRes
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import app.panel.dashboard.R
import app.panel.dashboard.ui.components.ItemGroup
import app.panel.dashboard.ui.components.Page
import app.panel.dashboard.ui.components.PageColumn
import app.panel.dashboard.ui.components.PanelIcon
import app.panel.dashboard.ui.components.PanelListItem
import app.panel.dashboard.ui.components.ShapedIcon
import app.panel.dashboard.ui.navigation.LocalNavigator
import app.panel.dashboard.ui.navigation.SettingsSectionRoute
import app.panel.dashboard.update.UpdateActivity

/** Catégories des paramètres ; mêmes identifiants que sur le site (`/settings/<id>`), pour les liens des alertes. */
enum class SettingsSection(
    val id: String,
    val title: String,
    val text: String,
    @DrawableRes val icon: Int,
    val content: @Composable ColumnScope.() -> Unit,
) {
    DISPLAY("affichage", "Affichage", "Thème et couleurs", R.drawable.ic_palette, { DisplaySettingsSection() }),
    GENERAL("general", "Général", "Page d’accueil, notes, présentation", R.drawable.ic_tune, { GeneralSection() }),
    NOTIFICATIONS("notifications", "Notifications", "Notes, devoirs, mails, rappel du soir", R.drawable.ic_notifications, { NotificationsSection() }),
    CONNECTIONS("connexions", "Connexions", "École, Google, assistant IA", R.drawable.ic_link, { ConnectionsSection() }),
    TIME("temps-libre", "Temps libre", "Horaires, pauses et trajets", R.drawable.ic_schedule, { TimeRulesSection() }),
    SECURITY("securite", "Compte et sécurité", "Profil, mot de passe, appareils", R.drawable.ic_shield, { AccountSection() }),
    ABOUT("a-propos", "À propos", "Version, licences", R.drawable.ic_info, { AboutSection() }),
    ;

    companion object {
        fun of(id: String) = if (id == "compte") SECURITY else entries.find { it.id == id }
    }
}

@Composable
fun SettingsScreen() {
    val navigator = LocalNavigator.current
    BoxWithConstraints(Modifier.fillMaxSize()) {
        if (maxWidth < 840.dp) {
            SettingsMenu(null) { navigator.open(SettingsSectionRoute(it.id)) }
            return@BoxWithConstraints
        }
        // Grand écran : le menu reste à côté de la catégorie ouverte.
        var section by rememberSaveable { mutableStateOf(SettingsSection.DISPLAY) }
        Row(Modifier.fillMaxSize()) {
            Box(Modifier.width(380.dp).fillMaxHeight()) { SettingsMenu(section) { section = it } }
            Box(Modifier.weight(1f).fillMaxHeight()) { key(section) { SectionPage(section, onBack = null) } }
        }
    }
}

@Composable
private fun SettingsMenu(selected: SettingsSection?, onOpen: (SettingsSection) -> Unit) {
    val navigator = LocalNavigator.current
    val context = LocalContext.current
    Page("Paramètres", onBack = navigator::back) { padding ->
        PageColumn(padding, spacing = 12.dp) {
            ItemGroup(SettingsSection.entries) { section, place ->
                PanelListItem(
                    section.title,
                    place = place,
                    text = section.text,
                    selected = section == selected,
                    leading = { ShapedIcon(section.icon) },
                    trailing = if (selected == null) ({ PanelIcon(R.drawable.ic_chevron_right) }) else null,
                    onClick = { onOpen(section) },
                )
            }
            PanelListItem(
                "Mise à jour",
                text = "Version installée et versions de test",
                leading = { ShapedIcon(R.drawable.ic_system_update) },
                trailing = { PanelIcon(R.drawable.ic_chevron_right) },
                onClick = { context.startActivity(Intent(context, UpdateActivity::class.java)) },
            )
        }
    }
}

@Composable
fun SettingsSectionScreen(route: SettingsSectionRoute) {
    val navigator = LocalNavigator.current
    SectionPage(SettingsSection.of(route.section) ?: SettingsSection.DISPLAY, navigator::back)
}

@Composable
private fun SectionPage(section: SettingsSection, onBack: (() -> Unit)?) = Page(section.title, onBack = onBack) { padding ->
    PageColumn(padding, spacing = 12.dp) { section.content(this) }
}
