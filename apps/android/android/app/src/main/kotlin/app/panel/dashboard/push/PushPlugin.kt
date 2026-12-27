package app.panel.dashboard.push

import android.Manifest
import android.content.Intent
import android.os.Build
import app.panel.dashboard.NotificationAccess
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import com.google.firebase.FirebaseApp
import com.google.firebase.installations.FirebaseInstallations
import com.google.firebase.messaging.FirebaseMessaging

/**
 * Abonnement de l'appareil aux alertes de Panel. La page reçoit l'identifiant Firebase et les clés publiques, à
 * enregistrer dans l'API ; jamais la clé privée.
 */
@CapacitorPlugin(
    name = "PanelPush",
    permissions = [Permission(alias = "notifications", strings = [Manifest.permission.POST_NOTIFICATIONS])],
)
class PushPlugin : Plugin() {
    private val store by lazy { PushStore(context) }

    /** Faux si l'application a été construite sans projet Firebase (google-services.json). */
    private val available by lazy { FirebaseApp.getApps(context).isNotEmpty() }

    override fun handleOnNewIntent(intent: Intent) {
        val url = intent.getStringExtra(PushMessagingService.EXTRA_OPEN_PAGE) ?: return
        // Consommé : la page ne se rouvre pas si Android recrée l'activité.
        intent.removeExtra(PushMessagingService.EXTRA_OPEN_PAGE)
        notifyListeners("open", JSObject().put("url", url), true)
    }

    @PluginMethod
    fun getState(call: PluginCall) = call.resolve(state())

    @PluginMethod
    fun requestNotifications(call: PluginCall) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            requestPermissionForAlias("notifications", call, "notificationsAnswered")
        } else {
            call.resolve(state())
        }
    }

    @PermissionCallback
    fun notificationsAnswered(call: PluginCall) = call.resolve(state())

    @PluginMethod
    fun subscribe(call: PluginCall) {
        if (!available) return call.reject("Firebase absent")
        val messaging = FirebaseMessaging.getInstance()
        messaging.isAutoInitEnabled = true
        messaging.register()
            .onSuccessTask { FirebaseInstallations.getInstance().id }
            .addOnSuccessListener { fid ->
                val keys = store.keys ?: PushCrypto.generate().also { store.keys = it }
                call.resolve(
                    JSObject()
                        .put("fid", fid)
                        .put("keys", JSObject().put("p256dh", keys.p256dh).put("auth", keys.auth)),
                )
            }
            .addOnFailureListener { call.reject("Abonnement impossible", it as? Exception) }
    }

    /** Les clés partent d'abord : même hors ligne, plus rien n'est lisible sur cet appareil. */
    @PluginMethod
    fun unsubscribe(call: PluginCall) {
        store.keys = null
        if (available) {
            FirebaseMessaging.getInstance().run {
                isAutoInitEnabled = false
                unregister()
            }
        }
        call.resolve()
    }

    private fun state() = JSObject()
        .put("available", available)
        .put("subscribed", store.keys != null)
        .put("notifications", NotificationAccess.state(context, getPermissionState("notifications")))
}
