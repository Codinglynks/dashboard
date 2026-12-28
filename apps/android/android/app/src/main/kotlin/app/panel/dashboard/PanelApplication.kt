package app.panel.dashboard

import android.app.Activity
import android.app.Application
import android.os.Bundle
import app.panel.dashboard.update.UpdateEngine
import app.panel.dashboard.update.UpdateWorker

class PanelApplication : Application() {
    val container by lazy { AppContainer(this) }

    override fun onCreate() {
        super.onCreate()
        ThemeSetting.restore(this)
        FileSaver.clear(this)
        registerActivityLifecycleCallbacks(Foreground)
        UpdateEngine.get(this).recover()
        // Une construction locale n'a pas la clé de signature des versions publiées : rien à installer.
        if (!BuildConfig.DEBUG) UpdateWorker.schedule(this)
    }
}

/** Panel est-il à l'écran ? Une mise à jour ferme l'application : elle n'est jamais lancée d'office à ce moment. */
object Foreground : Application.ActivityLifecycleCallbacks {
    @Volatile
    private var started = 0

    val visible: Boolean get() = started > 0

    override fun onActivityStarted(activity: Activity) {
        started++
    }

    override fun onActivityStopped(activity: Activity) {
        started--
    }

    override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) = Unit
    override fun onActivityResumed(activity: Activity) = Unit
    override fun onActivityPaused(activity: Activity) = Unit
    override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) = Unit
    override fun onActivityDestroyed(activity: Activity) = Unit
}
