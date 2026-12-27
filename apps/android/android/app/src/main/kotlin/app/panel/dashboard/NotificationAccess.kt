package app.panel.dashboard

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.getcapacitor.PermissionState

/** Autorisation des notifications, commune aux mises à jour et aux alertes de Panel. */
object NotificationAccess {
    fun allowed(context: Context): Boolean =
        granted(context) && NotificationManagerCompat.from(context).areNotificationsEnabled()

    fun granted(context: Context): Boolean = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
        ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
        PackageManager.PERMISSION_GRANTED

    /** Pour la page : `prompt` si Android peut encore poser la question. */
    fun state(context: Context, permission: PermissionState): String = when {
        allowed(context) -> "granted"
        Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU -> "denied"
        permission == PermissionState.PROMPT || permission == PermissionState.PROMPT_WITH_RATIONALE -> "prompt"
        else -> "denied"
    }
}
