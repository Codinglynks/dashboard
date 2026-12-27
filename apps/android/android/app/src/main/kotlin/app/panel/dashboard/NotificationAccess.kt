package app.panel.dashboard

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

/** Autorisation des notifications, commune aux mises à jour et aux alertes de Panel. */
object NotificationAccess {
    fun allowed(context: Context): Boolean =
        granted(context) && NotificationManagerCompat.from(context).areNotificationsEnabled()

    fun granted(context: Context): Boolean = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
        ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
        PackageManager.PERMISSION_GRANTED

    /** Réglages d'Android pour les notifications de Panel, seule issue après un refus définitif. */
    fun openSettings(context: Context) = context.startActivity(
        Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName),
    )
}
