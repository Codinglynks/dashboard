package app.panel.dashboard.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance

/** Rouge, orange, bleu et vert du site, en tons lisibles sur les cartes claires puis sombres. */
private val LightLevels = listOf(Color(0xFFD32020), Color(0xFFC27300), Color(0xFF0070C0), Color(0xFF00805F))
private val DarkLevels = listOf(Color(0xFFFF7066), Color(0xFFFFC000), Color(0xFF5CB3F7), Color(0xFF3CCB82))

/** Couleur d'un niveau de compétence, de 1 à 4 : elle a un sens et ne suit donc pas le fond d'écran. */
@Composable
fun skillColor(level: Int): Color =
    (if (MaterialTheme.colorScheme.surface.luminance() < 0.5f) DarkLevels else LightLevels)[level - 1]
