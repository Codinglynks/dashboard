package app.panel.dashboard.update

import android.Manifest
import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import app.panel.dashboard.MainActivity
import app.panel.dashboard.R

/**
 * Notifications de mise à jour, créées sur l'appareil. Une seule à la fois : chaque étape remplace la précédente.
 * Sans autorisation, rien n'est affiché ; l'écran de mise à jour donne les mêmes informations.
 */
class UpdateNotifications(private val context: Context) {
    private val manager = NotificationManagerCompat.from(context)

    fun available(manifest: UpdateManifest) = show(
        CHANNEL_UPDATES,
        context.getString(R.string.update_available),
        context.getString(R.string.update_available_text, manifest.versionName),
    )

    fun downloading(manifest: UpdateManifest, percent: Int) = show(
        CHANNEL_DOWNLOADS,
        context.getString(R.string.update_downloading, manifest.versionName),
        null,
    ) { setProgress(100, percent, false).setOngoing(true).setOnlyAlertOnce(true).setAutoCancel(false) }

    fun ready(manifest: UpdateManifest) = show(
        CHANNEL_UPDATES,
        context.getString(R.string.update_ready),
        context.getString(R.string.update_ready_text, manifest.versionName),
    )

    fun installed(versionName: String) = show(
        CHANNEL_UPDATES,
        context.getString(R.string.update_installed),
        context.getString(R.string.update_installed_text, versionName),
    )

    fun failed(manifest: UpdateManifest) = show(
        CHANNEL_UPDATES,
        context.getString(R.string.update_failed),
        context.getString(R.string.update_failed_text, manifest.versionName),
    )

    fun cancel() = manager.cancel(ID)

    @SuppressLint("MissingPermission")
    private fun show(
        channel: String,
        title: String,
        text: String?,
        more: NotificationCompat.Builder.() -> Unit = {},
    ) {
        if (!allowed(context)) return
        createChannels()
        val builder = NotificationCompat.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_notification)
            .setColor(ContextCompat.getColor(context, R.color.panel_accent))
            .setContentTitle(title)
            .setContentText(text)
            .setContentIntent(openUpdateScreen())
            .setAutoCancel(true)
        builder.more()
        manager.notify(ID, builder.build())
    }

    private fun openUpdateScreen(): PendingIntent = PendingIntent.getActivity(
        context,
        0,
        Intent(context, MainActivity::class.java)
            .putExtra(EXTRA_OPEN_UPDATE, true)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    private fun createChannels() = manager.createNotificationChannelsCompat(
        listOf(
            NotificationChannelCompat.Builder(CHANNEL_UPDATES, NotificationManagerCompat.IMPORTANCE_DEFAULT)
                .setName(context.getString(R.string.channel_updates))
                .setDescription(context.getString(R.string.channel_updates_description))
                .build(),
            NotificationChannelCompat.Builder(CHANNEL_DOWNLOADS, NotificationManagerCompat.IMPORTANCE_LOW)
                .setName(context.getString(R.string.channel_downloads))
                .build(),
        ),
    )

    companion object {
        const val EXTRA_OPEN_UPDATE = "app.panel.dashboard.OPEN_UPDATE"
        private const val CHANNEL_UPDATES = "updates"
        private const val CHANNEL_DOWNLOADS = "update-downloads"
        private const val ID = 1

        fun allowed(context: Context): Boolean {
            val granted = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
                ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
                PackageManager.PERMISSION_GRANTED
            return granted && NotificationManagerCompat.from(context).areNotificationsEnabled()
        }
    }
}
