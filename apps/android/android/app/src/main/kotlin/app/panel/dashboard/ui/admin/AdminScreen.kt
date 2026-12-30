package app.panel.dashboard.ui.admin

import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.PersistableBundle
import android.widget.Toast
import androidx.annotation.DrawableRes
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.DialogProperties
import app.panel.dashboard.R
import app.panel.dashboard.data.model.AdminLink
import app.panel.dashboard.data.model.AdminUnlock
import app.panel.dashboard.data.model.Role
import app.panel.dashboard.domain.fmtDateTime
import app.panel.dashboard.ui.auth.LocalDeviceKey
import app.panel.dashboard.ui.auth.TotpDialog
import app.panel.dashboard.ui.components.ItemGroup
import app.panel.dashboard.ui.components.Loader
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.LocalUser
import app.panel.dashboard.ui.components.MessageBox
import app.panel.dashboard.ui.components.Notice
import app.panel.dashboard.ui.components.Page
import app.panel.dashboard.ui.components.PageColumn
import app.panel.dashboard.ui.components.PanelIcon
import app.panel.dashboard.ui.components.PanelListItem
import app.panel.dashboard.ui.components.SecondaryButton
import app.panel.dashboard.ui.components.SessionScope
import app.panel.dashboard.ui.components.ShapedIcon
import app.panel.dashboard.ui.components.Tone
import app.panel.dashboard.ui.components.plannerState
import app.panel.dashboard.ui.components.rememberLoader
import app.panel.dashboard.ui.navigation.AdminSectionRoute
import app.panel.dashboard.ui.navigation.LocalNavigator
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** Rubriques de Panel Admin ; seules les invitations s'ouvrent sans code. */
enum class AdminSection(
    val id: String,
    val title: String,
    val text: String,
    @DrawableRes val icon: Int,
    val needsCode: Boolean = true,
    val content: @Composable (onBack: (() -> Unit)?) -> Unit,
) {
    INVITATIONS("invitations", "Invitations", "Inviter quelqu’un, liens en attente", R.drawable.ic_link, needsCode = false, { InvitationsPage(it) }),
    ACCOUNTS("comptes", "Comptes", "Rôles, accès et méthodes de connexion", R.drawable.ic_group, content = { AccountsPage(it) }),
    ANNOUNCEMENTS("annonces", "Annonces", "Messages à tous les utilisateurs", R.drawable.ic_campaign, content = { AnnouncementsPage(it) }),
    LOGS("journaux", "Journaux", "Connexions, synchros et erreurs", R.drawable.ic_description, content = { LogsPage(it) }),
    AUDIT("audit", "Audit", "Actions des administrateurs", R.drawable.ic_assignment, content = { AuditPage(it) }),
    SYNC("synchronisations", "Synchronisations", "École Directe et Gmail, par utilisateur", R.drawable.ic_sync, content = { SyncPage(it) }),
    MAINTENANCE("maintenance", "Maintenance", "Rechargement, version Android, confidentialité", R.drawable.ic_tune, content = { MaintenancePage(it) }),
    ;

    companion object {
        fun of(id: String) = entries.find { it.id == id }
    }
}

@Composable
fun AdminScreen() {
    val navigator = LocalNavigator.current
    BoxWithConstraints(Modifier.fillMaxSize()) {
        if (maxWidth < 840.dp) {
            AdminMenu(null) { navigator.open(AdminSectionRoute(it.id)) }
            return@BoxWithConstraints
        }
        // Grand écran : le menu reste à côté de la rubrique ouverte, relue à chaque visite.
        var section by rememberSaveable { mutableStateOf(AdminSection.INVITATIONS) }
        Row(Modifier.fillMaxSize()) {
            Box(Modifier.width(380.dp).fillMaxHeight()) { AdminMenu(section) { section = it } }
            Box(Modifier.weight(1f).fillMaxHeight()) { key(section) { SessionScope { section.content(null) } } }
        }
    }
}

@Composable
fun AdminSectionScreen(route: AdminSectionRoute) {
    val navigator = LocalNavigator.current
    (AdminSection.of(route.section) ?: AdminSection.INVITATIONS).content(navigator::back)
}

@Composable
private fun AdminMenu(selected: AdminSection?, onOpen: (AdminSection) -> Unit) {
    val api = LocalContainer.current.api
    val unlocked = LocalUser.current.adminUnlocked
    val navigator = LocalNavigator.current
    val scope = rememberCoroutineScope()
    Page("Administration", onBack = navigator::back) { padding ->
        PageColumn(padding, spacing = 12.dp) {
            if (!unlocked) UnlockNotice()
            ItemGroup(AdminSection.entries) { section, place ->
                val locked = section.needsCode && !unlocked
                PanelListItem(
                    section.title,
                    place = place,
                    text = section.text,
                    selected = section == selected,
                    leading = { ShapedIcon(section.icon) },
                    trailing = when {
                        locked -> ({ PanelIcon(R.drawable.ic_lock, "Code nécessaire") })
                        selected == null -> ({ PanelIcon(R.drawable.ic_chevron_right) })
                        else -> null
                    },
                    onClick = { scope.launch { if (!locked || api.onAdminCodeRequired()) onOpen(section) } },
                )
            }
        }
    }
}

@Composable
private fun UnlockNotice() {
    val api = LocalContainer.current.api
    val scope = rememberCoroutineScope()
    val trusted = LocalDeviceKey.current.deviceId != null
    Notice(
        if (trusted) DEVICE_TEXT else UNLOCK_TEXT,
        tone = Tone.INFO,
        title = "Accès protégé",
        icon = R.drawable.ic_lock,
        action = if (trusted) "Ouvrir" else "Saisir le code",
        onAction = { scope.launch { api.onAdminCodeRequired() } },
    )
}

private const val UNLOCK_TEXT = "Le code de votre application d’authentification ouvre toute l’administration pendant 15 minutes."
private const val DEVICE_TEXT =
    "L’empreinte ou le code de votre téléphone ouvre toute l’administration, jusqu’à ce que vous quittiez cette page."

/** Contenu réservé : remplacé par la demande du code tant que Panel Admin est verrouillé. */
@Composable
fun AdminGate(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    if (LocalUser.current.adminUnlocked) return content()
    val api = LocalContainer.current.api
    val scope = rememberCoroutineScope()
    val trusted = LocalDeviceKey.current.deviceId != null
    MessageBox(
        R.drawable.ic_lock,
        if (trusted) "Validez avec cet appareil" else "Validez votre code",
        modifier,
        if (trusted) DEVICE_TEXT else UNLOCK_TEXT,
        if (trusted) "Ouvrir" else "Saisir le code",
        { scope.launch { api.onAdminCodeRequired() } },
    )
}

/** Lecture réservée, reprise dès que le code est validé. */
@Composable
fun <T> rememberAdminLoader(vararg keys: Any?, load: suspend () -> T): Loader<T> {
    val unlocked = LocalUser.current.adminUnlocked
    val loader = rememberLoader("admin", *keys, load = load)
    LaunchedEffect(unlocked, loader) { if (unlocked && loader.error != null) loader.reload() }
    return loader
}

/** Code qui ouvre Panel Admin pour cette session. */
@Composable
fun AdminCodeDialog(onResult: (unlocked: Boolean) -> Unit) {
    val container = LocalContainer.current
    val key = LocalDeviceKey.current
    val hasDevice = container.session.user?.hasTrustedDevice == true
    val available by produceState(false, key, hasDevice) { value = hasDevice && key.isAvailable() }
    TotpDialog(
        { code ->
            val unlock = container.api.post<AdminUnlock>("/api/admin/unlock", buildJsonObject { put("code", code) })
            container.session.updateUser { it.copy(adminUnlockSeconds = unlock.adminUnlockSeconds, adminUnlockedByDevice = false) }
            onResult(true)
        },
        { onResult(false) },
        "$UNLOCK_TEXT Un code ne sert qu’une fois : juste après une connexion, attendez le suivant.",
        onUseDevice = if (available) {
            {
                key.unlock()
                onResult(true)
            }
        } else {
            null
        },
    )
}

val Role.label get() = if (this == Role.ADMIN) "Administrateur" else "Utilisateur"
val ROLE_CHOICES = listOf(Role.USER, Role.ADMIN).map { it to it.label }

/** Lien à usage unique : affiché une seule fois, donc fermé seulement avec son bouton. */
@Composable
fun LinkDialog(title: String, link: AdminLink, onClose: () -> Unit) {
    val context = LocalContext.current
    val zone = plannerState().zone
    AlertDialog(
        onDismissRequest = onClose,
        icon = { PanelIcon(R.drawable.ic_link) },
        title = { Text(title) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), Arrangement.spacedBy(12.dp)) {
                Text("Lien à usage unique, valable jusqu’au ${fmtDateTime(link.expiresAt, zone)}. Il ne sera plus affiché : copiez-le ou partagez-le maintenant.")
                SelectionContainer { Text(link.url, style = MaterialTheme.typography.bodyMediumEmphasized) }
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    SecondaryButton("Copier", { context.copySecret(link.url) })
                    SecondaryButton("Partager", { context.shareText(link.url) })
                }
            }
        },
        confirmButton = { TextButton(onClose) { Text("Fermer") } },
        properties = DialogProperties(dismissOnBackPress = false, dismissOnClickOutside = false),
    )
}

/** Presse-papiers ; Android 13 et plus masque le lien dans son aperçu et confirme lui-même la copie. */
private fun Context.copySecret(text: String) {
    val clip = ClipData.newPlainText("Lien Panel", text)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        clip.description.extras = PersistableBundle().apply { putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true) }
    }
    getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) Toast.makeText(this, "Lien copié", Toast.LENGTH_SHORT).show()
}

private fun Context.shareText(text: String) =
    startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), null))
