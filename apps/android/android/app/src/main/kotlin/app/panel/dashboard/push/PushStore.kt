package app.panel.dashboard.push

import android.content.Context
import androidx.core.content.edit

/** Clés de l'appareil, présentes seulement tant qu'il est abonné. Stockage privé, exclu des sauvegardes d'Android. */
class PushStore(context: Context) {
    private val preferences = context.getSharedPreferences("push", Context.MODE_PRIVATE)

    var keys: PushKeys?
        get() {
            val privateKey = preferences.getString("privateKey", null) ?: return null
            val p256dh = preferences.getString("p256dh", null) ?: return null
            val auth = preferences.getString("auth", null) ?: return null
            return PushKeys(privateKey, p256dh, auth)
        }
        set(value) = preferences.edit {
            clear()
            if (value != null) {
                putString("privateKey", value.privateKey)
                putString("p256dh", value.p256dh)
                putString("auth", value.auth)
            }
        }
}
