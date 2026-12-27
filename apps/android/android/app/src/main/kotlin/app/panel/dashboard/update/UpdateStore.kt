package app.panel.dashboard.update

import android.content.Context
import androidx.core.content.edit

enum class Status { IDLE, CHECKING, AVAILABLE, DOWNLOADING, READY, CONFIRMING, INSTALLING }

enum class Failure { NETWORK, STORAGE, CORRUPT, REJECTED, CANCELLED, INSTALL }

/** Ce qui doit survivre à la fermeture de l'application, notamment pendant une installation. */
class UpdateStore(context: Context) {
    private val preferences = context.getSharedPreferences("updates", Context.MODE_PRIVATE)

    var nightly: Boolean
        get() = preferences.getBoolean("nightly", false)
        set(value) = preferences.edit { putBoolean("nightly", value) }

    var status: Status
        get() = Status.entries.firstOrNull { it.name == preferences.getString("status", null) } ?: Status.IDLE
        set(value) = preferences.edit { putString("status", value.name) }

    var candidate: UpdateManifest?
        get() = preferences.getString("candidate", null)?.let { UpdateManifest.parse(it) }
        set(value) = preferences.edit { putString("candidate", value?.toJson()?.toString()) }

    var failure: Failure?
        get() = Failure.entries.firstOrNull { it.name == preferences.getString("failure", null) }
        set(value) = preferences.edit { putString("failure", value?.name) }

    /** Dernière vérification réussie, en millisecondes. */
    var lastCheck: Long
        get() = preferences.getLong("lastCheck", 0)
        set(value) = preferences.edit { putLong("lastCheck", value) }

    /** Version annulée ou en échec : plus téléchargée d'office, seulement à la demande. */
    var skippedVersion: Long
        get() = preferences.getLong("skippedVersion", 0)
        set(value) = preferences.edit { putLong("skippedVersion", value) }

    /** Version de l'application à son dernier démarrage : une différence signale une mise à jour. */
    var lastVersion: Long
        get() = preferences.getLong("lastVersion", 0)
        set(value) = preferences.edit { putLong("lastVersion", value) }

    /** Dernière version exigée connue : l'application reste bloquée hors ligne. */
    var minimum: String?
        get() = preferences.getString("minimum", null)
        set(value) = preferences.edit { putString("minimum", value) }

    var sessionId: Int
        get() = preferences.getInt("sessionId", -1)
        set(value) = preferences.edit { putInt("sessionId", value) }
}
