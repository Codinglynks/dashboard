package app.panel.dashboard.ui.startup

import android.content.Intent
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.statusBars
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.LifecycleResumeEffect
import app.panel.dashboard.BuildConfig
import app.panel.dashboard.R
import app.panel.dashboard.data.model.Announcement
import app.panel.dashboard.data.model.Announcements
import app.panel.dashboard.data.model.Ok
import app.panel.dashboard.data.model.ReleaseResponse
import app.panel.dashboard.data.repo.quietly
import app.panel.dashboard.domain.includesRelease
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.LocalNotify
import app.panel.dashboard.ui.components.PanelIcon
import app.panel.dashboard.update.Status
import app.panel.dashboard.update.UpdateActivity
import app.panel.dashboard.update.UpdateEngine
import app.panel.dashboard.update.UpdateManifest
import java.time.Duration
import java.time.Instant
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/**
 * Ce qui s'affiche de soi-même à l'ouverture, une chose à la fois : annonces des administrateurs (les urgentes d'abord, dans
 * l'ordre de l'API), nouveautés de la version installée, puis mise à jour disponible.
 */
@Composable
fun StartupHost(content: @Composable () -> Unit) {
    val container = LocalContainer.current
    val api = container.api
    var announcements by remember { mutableStateOf<Announcements?>(null) }
    var release by remember { mutableStateOf<ReleaseResponse?>(null) }
    var reopened by remember { mutableStateOf<Announcement?>(null) }
    var checked by remember { mutableStateOf(false) }
    var read by remember { mutableIntStateOf(0) }
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }

    LifecycleResumeEffect(Unit) {
        val job = container.scope.launch {
            now = System.currentTimeMillis()
            quietly { announcements = api.get<Announcements>("/api/announcements") }
            quietly { release = api.get<ReleaseResponse>("/api/app/release") }
            checked = true
        }
        onPauseOrDispose { job.cancel() }
    }
    // Une annonce urgente qui expire pendant que l'application est ouverte quitte le bandeau.
    LaunchedEffect(Unit) {
        while (true) {
            delay(60_000)
            now = System.currentTimeMillis()
        }
    }
    ConnectionMessages()

    val urgent = announcements?.urgent.orEmpty().filter { it.expiresAt == null || Instant.parse(it.expiresAt).toEpochMilli() > now }
    Column(Modifier.fillMaxSize()) {
        if (urgent.isNotEmpty()) UrgentBanner(urgent) { reopened = it }
        Column(if (urgent.isEmpty()) Modifier.fillMaxSize() else Modifier.fillMaxSize().consumeWindowInsets(WindowInsets.statusBars)) {
            content()
        }
    }

    val queue = announcements?.unread.orEmpty()
    val current = queue.firstOrNull()
    val installed = release?.takeIf { it.unread }?.release?.takeIf { includesRelease(BuildConfig.VERSION_NAME, it.version) }
    val again = reopened
    when {
        again != null -> AnnouncementDialog(again, null) { reopened = null }
        current != null -> AnnouncementDialog(current, (read + 1 to queue.size + read).takeIf { it.second > 1 }) {
            announcements = announcements?.copy(unread = queue.drop(1))
            read++
            container.scope.launch { quietly { api.post<Ok>("/api/announcements/${current.id}/read") } }
        }
        installed != null -> NewReleaseSheet(installed) {
            release = release?.copy(unread = false)
            container.scope.launch {
                quietly { api.post<Ok>("/api/app/release/seen", buildJsonObject { put("tag", installed.tag) }) }
            }
        }
        checked -> UpdatePrompt()
    }
}

@Composable
private fun ConnectionMessages() {
    val container = LocalContainer.current
    val notify = LocalNotify.current
    LaunchedEffect(container) {
        // L'état de départ n'est pas un changement.
        container.connectivity.state.map { it.offline }.distinctUntilChanged().drop(1).collect { offline ->
            // Hors ligne, la barre du bas l'indique déjà.
            if (!offline) notify("Connexion rétablie.")
        }
    }
}

/** « Plus tard » la repousse d'un jour. La suite se lit sur l'écran de mise à jour. */
@Composable
private fun UpdatePrompt() {
    val container = LocalContainer.current
    val context = LocalContext.current
    val engine = remember { UpdateEngine.get(context) }
    var candidate by remember { mutableStateOf<UpdateManifest?>(null) }
    DisposableEffect(engine) {
        val listener = {
            val state = engine.state()
            // Gardée tant que la fenêtre est ouverte : l'état repasse par « recherche » pendant une vérification.
            if (state.status == Status.READY || state.status == Status.AVAILABLE) {
                if (System.currentTimeMillis() >= container.preferences.updatePromptAfter) candidate = state.candidate
            }
        }
        engine.listeners += listener
        listener()
        onDispose { engine.listeners -= listener }
    }
    val update = candidate ?: return
    fun later() {
        container.preferences.updatePromptAfter = System.currentTimeMillis() + Duration.ofDays(1).toMillis()
        candidate = null
    }
    AlertDialog(
        onDismissRequest = ::later,
        icon = { PanelIcon(R.drawable.ic_system_update) },
        title = { Text("Mise à jour disponible") },
        text = {
            Text(
                "La version ${update.versionName} est disponible. Vous avez la ${BuildConfig.VERSION_NAME}. Panel se ferme pendant " +
                    "l’installation.",
            )
        },
        confirmButton = {
            Button({
                later()
                context.startActivity(Intent(context, UpdateActivity::class.java).putExtra(UpdateActivity.EXTRA_START, true))
            }) { Text("Mettre à jour") }
        },
        dismissButton = { TextButton(::later) { Text("Plus tard") } },
    )
}
