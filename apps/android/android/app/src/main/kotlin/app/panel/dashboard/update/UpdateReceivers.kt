package app.panel.dashboard.update

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import androidx.core.content.IntentCompat
import kotlin.concurrent.thread

/** Résultat d'une installation demandée par [UpdateEngine.install]. */
class InstallReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val session = intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1)
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        val confirmation = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_INTENT, Intent::class.java)
        val result = goAsync()
        thread {
            try {
                UpdateEngine.get(context).onInstallResult(session, status, confirmation)
            } finally {
                result.finish()
            }
        }
    }
}

/**
 * Android réveille l'application après sa mise à jour. Le nettoyage de l'APK et la notification sont faits par
 * `UpdateEngine.recover()`, au démarrage du processus (PanelApplication) : ce receveur sert à le démarrer.
 */
class PackageReplacedReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) = Unit
}
