package app.panel.dashboard.ui.more

import androidx.annotation.DrawableRes
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import app.panel.dashboard.R
import app.panel.dashboard.ui.components.ConfirmDialog
import app.panel.dashboard.ui.components.ItemGroup
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.LocalIntegrations
import app.panel.dashboard.ui.components.LocalUser
import app.panel.dashboard.ui.components.Page
import app.panel.dashboard.ui.components.PageColumn
import app.panel.dashboard.ui.components.PanelIcon
import app.panel.dashboard.ui.components.PanelListItem
import app.panel.dashboard.ui.components.SectionTitle
import app.panel.dashboard.ui.components.ShapedIcon
import app.panel.dashboard.ui.components.openSignedIn
import app.panel.dashboard.ui.components.openWeb
import app.panel.dashboard.ui.components.privacyUrl
import app.panel.dashboard.ui.components.rememberQuickAction
import app.panel.dashboard.ui.navigation.DocumentsRoute
import app.panel.dashboard.ui.navigation.GmailRoute
import app.panel.dashboard.ui.navigation.LocalNavigator
import app.panel.dashboard.ui.navigation.MessagesRoute
import app.panel.dashboard.ui.navigation.PatchNotesRoute
import app.panel.dashboard.ui.navigation.SchoolLifeRoute
import app.panel.dashboard.ui.navigation.SettingsRoute
import app.panel.dashboard.ui.navigation.SettingsSectionRoute
import app.panel.dashboard.ui.navigation.gmailAvailable

private class Entry(
    val title: String,
    @DrawableRes val icon: Int,
    val text: String? = null,
    val external: Boolean = false,
    val onOpen: () -> Unit,
)

@Composable
fun MoreScreen() {
    val container = LocalContainer.current
    val linked = LocalIntegrations.current
    val user = LocalUser.current
    val navigator = LocalNavigator.current
    val context = LocalContext.current
    val run = rememberQuickAction()
    var leaving by remember { mutableStateOf(false) }
    val school = linked.school

    Page("Plus") { padding ->
        PageColumn(padding, spacing = 12.dp) {
            ProfileCard { navigator.open(SettingsSectionRoute("compte")) }
            if (school.students.size > 1) {
                Column {
                    SectionTitle("Élève")
                    ItemGroup(school.students) { student, place ->
                        val chosen = student.id == school.selectedStudentId
                        PanelListItem(
                            student.name,
                            place = place,
                            text = student.className,
                            selected = chosen,
                            leading = { RadioButton(chosen, null) },
                            onClick = { if (!chosen) run { container.integrations.selectStudent(user.id, student.id) } },
                        )
                    }
                }
            }
            if (school.linked) {
                Entries(
                    linked.source.label,
                    listOf(
                        Entry("Messagerie", R.drawable.ic_forum) { navigator.open(MessagesRoute) },
                        Entry("Vie scolaire", R.drawable.ic_gavel, "Absences, retards et sanctions") { navigator.open(SchoolLifeRoute) },
                        Entry("Documents", R.drawable.ic_description) { navigator.open(DocumentsRoute) },
                    ),
                )
            }
            Entries(
                "Panel",
                buildList {
                    // Sans école, Gmail a son propre onglet.
                    if (school.linked && linked.gmailAvailable) add(Entry("Gmail", R.drawable.ic_mail) { navigator.open(GmailRoute) })
                    add(Entry("Paramètres", R.drawable.ic_settings) { navigator.open(SettingsRoute) })
                    if (user.isAdmin) {
                        add(
                            Entry("Administration", R.drawable.ic_admin_panel_settings, "Dans le navigateur", external = true) {
                                run { context.openSignedIn(container, "admin") }
                            },
                        )
                    }
                    add(Entry("Nouveautés", R.drawable.ic_campaign) { navigator.open(PatchNotesRoute) })
                    add(
                        Entry("Politique de confidentialité", R.drawable.ic_policy, external = true) {
                            context.openWeb(privacyUrl(container))
                        },
                    )
                },
            )
            PanelListItem("Se déconnecter", leading = { ShapedIcon(R.drawable.ic_logout) }, onClick = { leaving = true })
        }
    }
    if (leaving) {
        ConfirmDialog(
            "Se déconnecter ?",
            "Les données enregistrées sur cet appareil seront effacées.",
            "Se déconnecter",
            { container.session.logout() },
            { leaving = false },
            destructive = false,
            icon = R.drawable.ic_logout,
        )
    }
}

@Composable
private fun Entries(title: String, entries: List<Entry>) = Column {
    SectionTitle(title)
    ItemGroup(entries) { entry, place ->
        PanelListItem(
            entry.title,
            place = place,
            text = entry.text,
            leading = { ShapedIcon(entry.icon) },
            trailing = { PanelIcon(if (entry.external) R.drawable.ic_open_in_new else R.drawable.ic_chevron_right) },
            onClick = entry.onOpen,
        )
    }
}

@Composable
private fun ProfileCard(onOpen: () -> Unit) {
    val user = LocalUser.current
    val linked = LocalIntegrations.current
    val colors = MaterialTheme.colorScheme
    Surface(onOpen, Modifier.fillMaxWidth(), shape = RoundedCornerShape(28.dp), color = colors.primaryContainer, contentColor = colors.onPrimaryContainer) {
        Row(Modifier.padding(20.dp), Arrangement.spacedBy(16.dp), Alignment.CenterVertically) {
            Avatar(size = 64.dp)
            Column(Modifier.weight(1f)) {
                Text(user.displayName, style = MaterialTheme.typography.titleLargeEmphasized)
                Text(linked.student?.className ?: "Compte et sécurité", style = MaterialTheme.typography.bodyMedium)
            }
            PanelIcon(R.drawable.ic_chevron_right)
        }
    }
}
