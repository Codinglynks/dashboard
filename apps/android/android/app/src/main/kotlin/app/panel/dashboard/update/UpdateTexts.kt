package app.panel.dashboard.update

import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** Tailles et dates de l'écran de mise à jour. Panel n'existe qu'en français, quelle que soit la langue du téléphone. */
object UpdateTexts {
    fun megabytes(bytes: Long): String = String.format(Locale.FRANCE, "%.1f", bytes / 1_000_000.0)

    /** Jour (null : aujourd'hui) et heure. */
    fun dayAndHour(date: Date, now: Date): Pair<String?, String> {
        val key = format("yyyyMMdd")
        val day = if (key.format(date) == key.format(now)) null else format("d MMMM").format(date)
        return day to format("HH:mm").format(date)
    }

    private fun format(pattern: String) = SimpleDateFormat(pattern, Locale.FRANCE)
}
