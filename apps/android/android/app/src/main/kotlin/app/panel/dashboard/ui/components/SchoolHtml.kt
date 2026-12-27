package app.panel.dashboard.ui.components

import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.fromHtml
import androidx.compose.ui.text.style.TextDecoration
import app.panel.dashboard.domain.decodeSchoolHtml

private val IMAGES = Regex("<img[^>]*>", RegexOption.IGNORE_CASE)

/** Énoncé sur une ligne, pour les listes. */
fun plainText(content: String): String =
    AnnotatedString.fromHtml(clean(content)).text.replace(Regex("[\\s\\u00A0]+"), " ").trim()

private fun clean(content: String) = decodeSchoolHtml(content).replace(IMAGES, "")

/** Énoncé, contenu de séance ou message de l'école : leur mise en forme HTML devient du texte natif. */
@Composable
fun SchoolText(content: String, modifier: Modifier = Modifier, style: TextStyle = MaterialTheme.typography.bodyLarge) {
    val text = htmlText(remember(content) { clean(content) })
    SelectionContainer(modifier) { Text(text, style = style) }
}

/** HTML simple en texte natif ; ses liens s'ouvrent dans le navigateur. */
@Composable
fun htmlText(html: String): AnnotatedString {
    val context = LocalContext.current
    val link = MaterialTheme.colorScheme.primary
    return remember(html, link) {
        AnnotatedString.fromHtml(
            html,
            TextLinkStyles(SpanStyle(link, textDecoration = TextDecoration.Underline)),
            { annotation -> (annotation as? LinkAnnotation.Url)?.let { context.openWeb(it.url) } },
        ).trimmed()
    }
}

private fun AnnotatedString.trimmed(): AnnotatedString {
    val start = text.indexOfFirst { !it.isWhitespace() }
    return if (start < 0) AnnotatedString("") else subSequence(start, text.indexOfLast { !it.isWhitespace() } + 1)
}
