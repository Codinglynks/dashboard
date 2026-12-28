package app.panel.dashboard.update

import android.Manifest
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.addCallback
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.net.toUri
import app.panel.dashboard.MainActivity
import app.panel.dashboard.NotificationAccess
import app.panel.dashboard.PanelApplication
import app.panel.dashboard.ui.theme.PanelTheme
import kotlin.concurrent.thread

/**
 * Écran de mise à jour, en Material 3 (docs/android.md). Ouvert depuis Panel ou une notification, il montre aussi les
 * options ; si Panel exige une version plus récente, il remplace l'application et ne se quitte pas autrement.
 */
class UpdateActivity : AppCompatActivity() {
    private val engine by lazy { UpdateEngine.get(this) }
    private val listener = { runOnUiThread(::refresh) }
    private lateinit var actions: UpdateActions
    private var ui by mutableStateOf<UpdateUi?>(null)

    /** Étape suivante déjà demandée : par « Mettre à jour » dans Panel, ou d'office si la version est exigée. */
    private var started = false

    private var blocked = false
    private var couldExplain = false

    private val notificationRequest = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        // Android n'a pas posé la question (refus définitif) : il ne reste que ses réglages.
        if (!granted && !couldExplain && !canAskNotifications()) openNotificationSettings()
        refresh()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        started = savedInstanceState?.getBoolean(STARTED) ?: false
        actions = UpdateActions(
            back = ::close,
            check = { UpdateWorker.onDemand(this) },
            install = ::install,
            setNightly = { enabled ->
                engine.setNightly(enabled)
                UpdateWorker.onDemand(this)
            },
            openInstallSettings = {
                open(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES) { data = "package:$packageName".toUri() }
            },
            enableNotifications = ::enableNotifications,
        )
        onBackPressedDispatcher.addCallback(this) { close() }
        engine.listeners += listener
        refresh()
        val dynamicColor = (application as PanelApplication).container.preferences.display.value.dynamicColor
        setContent { ui?.let { PanelTheme(dynamicColor = dynamicColor) { UpdateScreen(it, actions) } } }
        RequiredUpdate.watch(this, ::onRequirement)
        if (intent.getBooleanExtra(EXTRA_START, false)) start()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (!intent.getBooleanExtra(EXTRA_START, false)) return
        started = false
        start()
    }

    /** Retour des réglages d'Android : les autorisations ont pu changer. */
    override fun onResume() {
        super.onResume()
        refresh()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putBoolean(STARTED, started)
    }

    override fun onDestroy() {
        engine.listeners -= listener
        super.onDestroy()
    }

    private fun refresh() {
        ui = UpdateUi(engine.state(), engine.isOutdated(), NotificationAccess.allowed(this))
    }

    private fun onRequirement(outdated: Boolean) {
        val lifted = blocked && !outdated
        blocked = outdated
        refresh()
        if (outdated) start() else if (lifted) close()
    }

    private fun start() {
        if (started) return
        started = true
        val state = engine.state()
        when (state.status) {
            Status.READY -> if (state.canInstall && !engine.isOutdated()) install()
            Status.IDLE, Status.AVAILABLE -> UpdateWorker.onDemand(this)
            else -> Unit
        }
    }

    /** Copie de l'APK : hors du fil principal. */
    private fun install() {
        thread { engine.install() }
    }

    /** Version exigée : quitte l'application. Sinon, retour à Panel, ouvert au besoin (notification). */
    private fun close() {
        if (engine.isOutdated()) return finishAffinity()
        if (isTaskRoot) startActivity(Intent(this, MainActivity::class.java))
        finish()
    }

    private fun enableNotifications() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !NotificationAccess.granted(this)) {
            couldExplain = canAskNotifications()
            notificationRequest.launch(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            openNotificationSettings()
        }
    }

    private fun canAskNotifications() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
        shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)

    private fun openNotificationSettings() =
        open(Settings.ACTION_APP_NOTIFICATION_SETTINGS) { putExtra(Settings.EXTRA_APP_PACKAGE, packageName) }

    private fun open(action: String, more: Intent.() -> Unit) = startActivity(Intent(action).apply(more))

    companion object {
        const val EXTRA_START = "app.panel.dashboard.START_UPDATE"
        private const val STARTED = "started"
    }
}
