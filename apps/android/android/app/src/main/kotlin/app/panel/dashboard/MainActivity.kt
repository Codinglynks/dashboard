package app.panel.dashboard

import android.content.Intent
import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AppCompatActivity
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import app.panel.dashboard.data.repo.SessionState
import app.panel.dashboard.push.PushMessagingService
import app.panel.dashboard.ui.navigation.PageRequest
import app.panel.dashboard.ui.navigation.PanelApp
import app.panel.dashboard.update.RequiredUpdate
import app.panel.dashboard.update.UpdateEngine
import app.panel.dashboard.update.UpdateWorker

class MainActivity : AppCompatActivity() {
    private val request = PageRequest()

    override fun onCreate(savedInstanceState: Bundle?) {
        val container = (application as PanelApplication).container
        // L'écran de démarrage reste jusqu'à la réponse de la session : pas de page de connexion entrevue.
        installSplashScreen().setKeepOnScreenCondition { container.session.state.value is SessionState.Loading }
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        if (savedInstanceState == null) openRequested(intent)
        setContent { PanelApp(container, request) }
        RequiredUpdate.watch(this) { outdated -> if (outdated) RequiredUpdate.show(this) }
        // Une construction locale n'a pas la clé de signature des versions publiées : rien à installer.
        if (!BuildConfig.DEBUG && System.currentTimeMillis() - UpdateEngine.get(this).state().lastCheck > CHECK_INTERVAL) {
            UpdateWorker.onLaunch(this)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        openRequested(intent)
    }

    /** Page d'une alerte, ouverte une seule fois : l'application rouverte depuis les récentes garde le même intent. */
    private fun openRequested(intent: Intent) {
        if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
        request.url = intent.getStringExtra(PushMessagingService.EXTRA_OPEN_PAGE) ?: return
        intent.removeExtra(PushMessagingService.EXTRA_OPEN_PAGE)
    }

    private companion object {
        const val CHECK_INTERVAL = 60 * 60_000L
    }
}
