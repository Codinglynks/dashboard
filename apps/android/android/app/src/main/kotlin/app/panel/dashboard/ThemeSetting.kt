package app.panel.dashboard

import android.app.UiModeManager
import android.content.Context
import android.os.Build
import androidx.appcompat.app.AppCompatDelegate
import androidx.core.content.edit

/**
 * Thème choisi dans Panel (clair, sombre ou automatique), appliqué au mode nuit de l'application : écran de
 * démarrage, fond de la fenêtre et couleur des icônes des barres système en découlent.
 */
object ThemeSetting {
    private const val PREFERENCES = "theme"
    private const val KEY = "mode"

    /** Android 12+ garde ce choix lui-même et l'applique dès l'écran de démarrage ; avant, il faut le relire. */
    fun restore(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) return
        val mode = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE).getString(KEY, null)
        AppCompatDelegate.setDefaultNightMode(compatMode(mode))
    }

    fun set(context: Context, mode: String) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            context.getSystemService(UiModeManager::class.java).setApplicationNightMode(
                when (mode) {
                    "dark" -> UiModeManager.MODE_NIGHT_YES
                    "light" -> UiModeManager.MODE_NIGHT_NO
                    else -> UiModeManager.MODE_NIGHT_AUTO
                },
            )
            return
        }
        context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE).edit { putString(KEY, mode) }
        AppCompatDelegate.setDefaultNightMode(compatMode(mode))
    }

    private fun compatMode(mode: String?) = when (mode) {
        "dark" -> AppCompatDelegate.MODE_NIGHT_YES
        "light" -> AppCompatDelegate.MODE_NIGHT_NO
        else -> AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM
    }
}
