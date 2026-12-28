package app.panel.dashboard.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.luminance
import app.panel.dashboard.domain.normalizedSubject

data class ColorPair(val container: Color, val content: Color)

/** Couleur propre à une matière, la même partout, rapprochée des couleurs du téléphone. */
@Composable
fun subjectColors(subject: String): ColorPair {
    val scheme = MaterialTheme.colorScheme
    return remember(subject, scheme) {
        val dark = scheme.surface.luminance() < 0.5f
        val hue = (normalizedSubject(subject).fold(7) { hash, char -> hash * 31 + char.code } and 0xFFFF) % 24 * 15f
        val container = if (dark) Color.hsl(hue, 0.32f, 0.27f) else Color.hsl(hue, 0.62f, 0.87f)
        val content = if (dark) Color.hsl(hue, 0.65f, 0.90f) else Color.hsl(hue, 0.55f, 0.17f)
        ColorPair(lerp(container, scheme.primaryContainer, 0.15f), content)
    }
}
