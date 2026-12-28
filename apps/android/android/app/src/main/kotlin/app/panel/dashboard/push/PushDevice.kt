package app.panel.dashboard.push

import android.content.Context
import androidx.core.content.edit
import app.panel.dashboard.NotificationAccess
import app.panel.dashboard.data.api.ApiException
import app.panel.dashboard.data.api.PanelApi
import app.panel.dashboard.data.model.Ok
import app.panel.dashboard.data.model.PushStatus
import com.google.android.gms.tasks.Task
import com.google.firebase.FirebaseApp
import com.google.firebase.installations.FirebaseInstallations
import com.google.firebase.messaging.FirebaseMessaging
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject

/** `UNSUPPORTED` : application construite sans Firebase, ou instance qui ne peut pas envoyer d'alertes. */
enum class PushState { UNSUPPORTED, BLOCKED, OFF, ON }

/** Abonnement de cet appareil aux alertes de Panel (Firebase), enregistré par l'API pour la session. */
class PushDevice(private val context: Context, private val api: PanelApi) {
    private val store = PushStore(context)
    private val owners = context.getSharedPreferences("push-owner", Context.MODE_PRIVATE)

    /** Compte pour lequel l'appareil est abonné : réabonné après une reconnexion, jamais pour un autre compte. */
    private var owner: String?
        get() = owners.getString("user", null)
        set(value) = owners.edit { putString("user", value) }

    private val hasFirebase by lazy { FirebaseApp.getApps(context).isNotEmpty() }

    private suspend fun available() = hasFirebase && api.get<PushStatus>("/api/push").fcm

    suspend fun state(): PushState = when {
        !available() -> PushState.UNSUPPORTED
        store.keys != null && NotificationAccess.allowed(context) -> PushState.ON
        NotificationAccess.granted(context) && !NotificationAccess.allowed(context) -> PushState.BLOCKED
        else -> PushState.OFF
    }

    /** L'autorisation d'Android est déjà donnée. */
    suspend fun enable(user: String) {
        try {
            subscribe(user)
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            // Rien ne reste abonné à moitié : ni clé sur l'appareil, ni case cochée.
            release()
            if (error is ApiException) throw error
            throw ApiException(
                0,
                "push_subscribe",
                "L’application n’a pas pu s’abonner aux notifications. Vérifiez votre connexion et les services Google Play, puis réessayez.",
            )
        }
    }

    suspend fun disable() {
        api.delete<Ok>(SUBSCRIPTION)
        owner = null
        release()
    }

    /** À l'ouverture : rattache l'abonnement à la session en cours, ou le coupe s'il vient d'un autre compte. */
    suspend fun sync(user: String) {
        try {
            if (!NotificationAccess.allowed(context) || !available()) return
            val previous = owner
            if (previous != null && previous != user) release() else if (previous != null || store.keys != null) subscribe(user)
        } catch (error: CancellationException) {
            throw error
        } catch (_: Exception) {
            // Hors ligne ou Firebase injoignable : nouvel essai à la prochaine ouverture.
        }
    }

    private suspend fun subscribe(user: String) {
        val messaging = FirebaseMessaging.getInstance()
        messaging.isAutoInitEnabled = true
        messaging.register().await()
        val id = FirebaseInstallations.getInstance().id.await()
        val keys = store.keys ?: PushCrypto.generate().also { store.keys = it }
        api.put<Ok>(
            SUBSCRIPTION,
            buildJsonObject {
                put("fid", id)
                putJsonObject("keys") {
                    put("p256dh", keys.p256dh)
                    put("auth", keys.auth)
                }
            },
        )
        owner = user
    }

    /** Les clés partent d'abord : même hors ligne, plus rien n'est lisible sur cet appareil. */
    fun release() {
        store.keys = null
        if (!hasFirebase) return
        FirebaseMessaging.getInstance().run {
            isAutoInitEnabled = false
            unregister()
        }
    }

    private companion object {
        const val SUBSCRIPTION = "/api/push/subscription"
    }
}

private suspend fun <T> Task<T>.await(): T = suspendCancellableCoroutine { continuation ->
    addOnSuccessListener { continuation.resume(it) }
    addOnFailureListener { continuation.resumeWithException(it) }
}
