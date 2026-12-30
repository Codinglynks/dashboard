package app.panel.dashboard.data

import android.content.Context
import androidx.core.content.edit
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update

enum class ThemeMode(val id: String, val label: String) {
    AUTO("auto", "Automatique"),
    LIGHT("light", "Clair"),
    DARK("dark", "Sombre"),
}

/** Réglages d'affichage, propres à l'appareil. */
data class DisplaySettings(
    val theme: ThemeMode = ThemeMode.AUTO,
    /** Couleurs du fond d'écran (Android 12 et plus). */
    val dynamicColor: Boolean = true,
    /** Barème d'affichage des notes : 20, ou celui de chaque note. */
    val uniformScale: Boolean = false,
)

/** Couches de l'agenda ; `null` : valeur d'office. */
data class LayerChoice(val layers: Map<String, Boolean> = emptyMap())

class Preferences(context: Context) {
    private val store = context.getSharedPreferences("panel", Context.MODE_PRIVATE)

    private val currentDisplay = MutableStateFlow(readDisplay())
    val display = currentDisplay.asStateFlow()

    private val currentExcluded = MutableStateFlow(store.getStringSet("excluded", null).orEmpty().toSet())

    /** Matières retirées du calcul des moyennes (`période:matière`). */
    val excludedSubjects = currentExcluded.asStateFlow()

    private val currentLayers = MutableStateFlow(readLayers())
    val layers = currentLayers.asStateFlow()

    private fun readDisplay() = DisplaySettings(
        theme = ThemeMode.entries.find { it.id == store.getString("theme", null) } ?: ThemeMode.AUTO,
        dynamicColor = store.getBoolean("dynamicColor", true),
        uniformScale = store.getBoolean("uniformScale", false),
    )

    fun updateDisplay(change: (DisplaySettings) -> DisplaySettings) {
        currentDisplay.update(change)
        val next = currentDisplay.value
        store.edit {
            putString("theme", next.theme.id)
            putBoolean("dynamicColor", next.dynamicColor)
            putBoolean("uniformScale", next.uniformScale)
        }
    }

    fun toggleExcluded(key: String) {
        currentExcluded.update { if (key in it) it - key else it + key }
        store.edit { putStringSet("excluded", currentExcluded.value) }
    }

    private fun readLayers() = LayerChoice(
        listOf("courses", "event", "slot", "task").filter { store.contains("layer:$it") }
            .associateWith { store.getBoolean("layer:$it", true) },
    )

    fun setLayer(id: String, shown: Boolean) {
        currentLayers.update { LayerChoice(it.layers + (id to shown)) }
        store.edit { putBoolean("layer:$id", shown) }
    }

    /** Nombre de jours affichés par l’agenda : 1, 3 ou 7 ; 0 tant qu’il n’a pas été choisi. */
    var agendaDays: Int
        get() = store.getInt("agendaDays", 0)
        set(value) = store.edit { putInt("agendaDays", value) }

    fun lastWarmup(user: String): Long? = store.getLong("warmup:$user", 0).takeIf { it > 0 }

    fun setLastWarmup(user: String, at: Long) = store.edit { putLong("warmup:$user", at) }

    /** Dernière école affichée, quand son statut est illisible (hors ligne). */
    fun lastSchool(user: String): String? = store.getString("school:$user", null)

    fun setLastSchool(user: String, school: String) = store.edit { putString("school:$user", school) }

    /** Identifiant (non secret) de cet appareil parmi les appareils de confiance du compte. */
    fun trustedDevice(user: String): String? = store.getString("trustedDevice:$user", null)

    fun setTrustedDevice(user: String, id: String?) = store.edit { putString("trustedDevice:$user", id) }

    /** « Plus tard » sur une mise à jour : pas reproposée avant ce moment. */
    var updatePromptAfter: Long
        get() = store.getLong("updatePromptAfter", 0)
        set(value) = store.edit { putLong("updatePromptAfter", value) }

    /** Compte dont les données sont enregistrées sur l'appareil. */
    var lastUser: String?
        get() = store.getString("lastUser", null)
        set(value) = store.edit { putString("lastUser", value) }
}
