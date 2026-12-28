package app.panel.dashboard.ui.auth

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withLink
import androidx.compose.ui.unit.dp
import app.panel.dashboard.R
import app.panel.dashboard.ui.components.CheckRow
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.PanelIcon
import app.panel.dashboard.ui.components.PopIn
import app.panel.dashboard.ui.components.openWeb
import app.panel.dashboard.ui.components.privacyUrl
import app.panel.dashboard.ui.theme.page

/** Page d'authentification ou étape obligatoire : logo, titre et formulaire centrés. */
@Composable
fun AuthLayout(
    title: String,
    text: String?,
    footer: @Composable () -> Unit = {},
    content: @Composable ColumnScope.() -> Unit,
) = Box(
    Modifier.fillMaxSize().background(MaterialTheme.colorScheme.page).safeDrawingPadding().imePadding(),
    Alignment.Center,
) {
    Column(
        Modifier.widthIn(max = 480.dp).verticalScroll(rememberScrollState()).padding(horizontal = 24.dp, vertical = 32.dp),
        Arrangement.spacedBy(12.dp),
        Alignment.CenterHorizontally,
    ) {
        PopIn { PanelLogo() }
        Text(
            title,
            style = MaterialTheme.typography.headlineLargeEmphasized,
            textAlign = TextAlign.Center,
            modifier = Modifier.padding(top = 8.dp),
        )
        if (text != null) {
            Text(
                text,
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                modifier = Modifier.padding(bottom = 12.dp),
            )
        }
        content()
        footer()
    }
}

@Composable
fun PanelLogo(modifier: Modifier = Modifier) = Box(
    modifier.size(112.dp).clip(MaterialShapes.Cookie12Sided.toShape()).background(MaterialTheme.colorScheme.primaryContainer),
    Alignment.Center,
) { PanelIcon(R.drawable.ic_panel, modifier = Modifier.size(72.dp), tint = MaterialTheme.colorScheme.onPrimaryContainer) }

private val LinkStyle
    @Composable get() = TextLinkStyles(SpanStyle(MaterialTheme.colorScheme.primary, fontWeight = FontWeight.Medium))

/** Texte suivi du lien vers la politique de confidentialité. */
@Composable
fun privacyText(before: String, after: String = "") = run {
    val context = LocalContext.current
    val url = privacyUrl(LocalContainer.current)
    val styles = LinkStyle
    buildAnnotatedString {
        append(before)
        withLink(LinkAnnotation.Clickable("privacy", styles) { context.openWeb(url) }) { append("politique de confidentialité") }
        append(after)
    }
}

@Composable
fun PrivacyCheck(checked: Boolean, onChange: (Boolean) -> Unit) =
    CheckRow(privacyText("J’ai lu et j’accepte la "), checked, onChange)

@Composable
fun FinePrint(text: AnnotatedString) = Text(
    text,
    style = MaterialTheme.typography.bodySmall,
    color = MaterialTheme.colorScheme.onSurfaceVariant,
    textAlign = TextAlign.Center,
    modifier = Modifier.fillMaxWidth(),
)

@Composable
fun LogoutButton(onClick: () -> Unit) =
    TextButton(onClick, Modifier.heightIn(min = 48.dp)) { Text("Se déconnecter") }
