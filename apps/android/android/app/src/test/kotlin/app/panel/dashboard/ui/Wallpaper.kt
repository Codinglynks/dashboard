package app.panel.dashboard.ui

import android.annotation.SuppressLint
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.ui.graphics.Color
import com.google.android.material.color.utilities.Hct
import com.google.android.material.color.utilities.MaterialDynamicColors
import com.google.android.material.color.utilities.SchemeTonalSpot

/** Couleurs qu'Android tirerait d'un fond d'écran dominé par [seed] (Material You). */
@SuppressLint("RestrictedApi")
fun wallpaper(seed: Long): (Boolean) -> ColorScheme = { dark ->
    val scheme = SchemeTonalSpot(Hct.fromInt(seed.toInt()), dark, 0.0)
    val roles = MaterialDynamicColors()
    fun color(role: com.google.android.material.color.utilities.DynamicColor) = Color(role.getArgb(scheme))
    (if (dark) darkColorScheme() else lightColorScheme()).copy(
        primary = color(roles.primary()),
        onPrimary = color(roles.onPrimary()),
        primaryContainer = color(roles.primaryContainer()),
        onPrimaryContainer = color(roles.onPrimaryContainer()),
        secondary = color(roles.secondary()),
        onSecondary = color(roles.onSecondary()),
        secondaryContainer = color(roles.secondaryContainer()),
        onSecondaryContainer = color(roles.onSecondaryContainer()),
        tertiary = color(roles.tertiary()),
        onTertiary = color(roles.onTertiary()),
        tertiaryContainer = color(roles.tertiaryContainer()),
        onTertiaryContainer = color(roles.onTertiaryContainer()),
        background = color(roles.background()),
        onBackground = color(roles.onBackground()),
        surface = color(roles.surface()),
        onSurface = color(roles.onSurface()),
        surfaceVariant = color(roles.surfaceVariant()),
        onSurfaceVariant = color(roles.onSurfaceVariant()),
        surfaceBright = color(roles.surfaceBright()),
        surfaceDim = color(roles.surfaceDim()),
        surfaceContainerLowest = color(roles.surfaceContainerLowest()),
        surfaceContainerLow = color(roles.surfaceContainerLow()),
        surfaceContainer = color(roles.surfaceContainer()),
        surfaceContainerHigh = color(roles.surfaceContainerHigh()),
        surfaceContainerHighest = color(roles.surfaceContainerHighest()),
        outline = color(roles.outline()),
        outlineVariant = color(roles.outlineVariant()),
        inverseSurface = color(roles.inverseSurface()),
        inverseOnSurface = color(roles.inverseOnSurface()),
    )
}
