package app.panel.dashboard.push

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import app.panel.dashboard.MainActivity
import app.panel.dashboard.NotificationAccess
import app.panel.dashboard.R
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import java.security.GeneralSecurityException

/** Alertes de Panel (notes, devoirs, mails, rappel du soir), reçues même application fermée. */
class PushMessagingService : FirebaseMessagingService() {
    override fun onMessageReceived(message: RemoteMessage) {
        val payload = message.data["payload"] ?: return
        // Déconnecté entre-temps : les clés n'existent plus et le message reste illisible.
        val keys = PushStore(this).keys ?: return
        val json = try {
            PushCrypto.decrypt(payload, keys)
        } catch (_: GeneralSecurityException) {
            return
        } catch (_: IllegalArgumentException) {
            return
        }
        PushMessage.parse(json)?.let { show(this, it, message.messageId ?: payload) }
    }

    @SuppressLint("MissingPermission")
    private fun show(context: Context, message: PushMessage, id: String) {
        if (!NotificationAccess.allowed(context)) return
        val manager = NotificationManagerCompat.from(context)
        manager.createNotificationChannel(
            NotificationChannelCompat.Builder(CHANNEL, NotificationManagerCompat.IMPORTANCE_HIGH)
                .setName(context.getString(R.string.channel_alerts))
                .setDescription(context.getString(R.string.channel_alerts_description))
                .build(),
        )
        // Une alerte remplace la précédente de même `tag` ; sans `tag`, chacune a la sienne.
        val tag = "alert:${message.tag ?: id}"
        val open = Intent(context, MainActivity::class.java)
            .putExtra(EXTRA_OPEN_PAGE, message.url)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        manager.notify(
            tag,
            NOTIFICATION_ID,
            NotificationCompat.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_notification)
                .setColor(ContextCompat.getColor(context, R.color.panel_accent))
                .setContentTitle(message.title)
                .setContentText(message.body)
                .setStyle(NotificationCompat.BigTextStyle().bigText(message.body))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setContentIntent(
                    PendingIntent.getActivity(
                        context,
                        tag.hashCode(),
                        open,
                        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
                    ),
                )
                .setAutoCancel(true)
                .build(),
        )
    }

    companion object {
        const val EXTRA_OPEN_PAGE = "app.panel.dashboard.OPEN_PAGE"
        private const val CHANNEL = "alerts"
        private const val NOTIFICATION_ID = 2
    }
}
