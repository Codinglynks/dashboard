package app.panel.dashboard.update

import android.content.Intent
import androidx.activity.ComponentActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import kotlin.time.Duration.Companion.minutes
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Version exigée par Panel (Admin), vérifiée sans passer par la page : au lancement, au retour dans l'application, puis
 * régulièrement tant qu'elle est à l'écran.
 */
object RequiredUpdate {
    private val INTERVAL = 5.minutes

    /** [onState] reçoit d'abord la dernière réponse connue, puis chaque nouvelle. */
    fun watch(activity: ComponentActivity, onState: (outdated: Boolean) -> Unit) {
        val engine = UpdateEngine.get(activity)
        activity.lifecycleScope.launch {
            activity.repeatOnLifecycle(Lifecycle.State.STARTED) {
                onState(engine.isOutdated())
                while (true) {
                    withContext(Dispatchers.IO) { engine.refreshMinimum() }
                    onState(engine.isOutdated())
                    delay(INTERVAL)
                }
            }
        }
    }

    /** L'écran de mise à jour prend la place de Panel. */
    fun show(activity: ComponentActivity) {
        if (activity.isFinishing) return
        activity.startActivity(Intent(activity, UpdateActivity::class.java))
        activity.finish()
    }
}
