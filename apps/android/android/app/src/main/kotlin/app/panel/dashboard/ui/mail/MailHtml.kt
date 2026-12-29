package app.panel.dashboard.ui.mail

import android.annotation.SuppressLint
import android.view.ViewGroup
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import app.panel.dashboard.AppContainer
import app.panel.dashboard.domain.isPlainMail
import app.panel.dashboard.isInline
import app.panel.dashboard.lockDown
import app.panel.dashboard.refusedResource
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.Notice
import app.panel.dashboard.ui.components.htmlText
import app.panel.dashboard.ui.components.openExternally
import java.io.IOException

private const val IMAGE_PATH = "/api/gmail/image"

/** Corps d'un mail, déjà nettoyé par l'API : texte natif, ou vue verrouillée s'il a sa propre mise en page. */
@Composable
fun MailHtml(html: String, modifier: Modifier = Modifier) {
    if (remember(html) { isPlainMail(html) }) {
        SelectionContainer(modifier) { Text(htmlText(html), style = MaterialTheme.typography.bodyLarge) }
    } else {
        StyledMail(html, modifier)
    }
}

/** Les mails mis en page prévoient un fond blanc : il est gardé en thème sombre, sans quoi leurs couleurs seraient illisibles. */
@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun StyledMail(html: String, modifier: Modifier) {
    val container = LocalContainer.current
    var crashed by remember(html) { mutableStateOf(false) }
    if (crashed) return Notice("Ce mail n’a pas pu être affiché. Vous pouvez l’ouvrir dans Gmail.", modifier)
    Surface(modifier.fillMaxWidth(), RoundedCornerShape(16.dp), Color.White) {
        Box(Modifier.padding(8.dp)) {
            AndroidView(
                factory = { context ->
                    WebView(context).apply {
                        layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                        lockDown()
                        settings.useWideViewPort = true
                        settings.loadWithOverviewMode = true
                        settings.builtInZoomControls = true
                        settings.displayZoomControls = false
                        isVerticalScrollBarEnabled = false
                        webViewClient = MailClient(container) { crashed = true }
                        loadDataWithBaseURL("${container.origin}/", page(html), "text/html", "utf-8", null)
                    }
                },
                modifier = Modifier.fillMaxWidth(),
                onRelease = { it.destroy() },
            )
        }
    }
}

private fun page(html: String) = """
    <!doctype html><html lang="fr"><head><meta name="viewport" content="width=device-width">
    <style>body{margin:0;font:16px/1.5 sans-serif;color:#1b1b1f;overflow-wrap:anywhere}img{max-width:100%;height:auto}
    table{max-width:100%}</style></head><body>$html</body></html>
""".trimIndent()

/** Seules les images relayées par Panel sont lues ; un lien s'ouvre dans le navigateur. */
private class MailClient(private val container: AppContainer, private val onCrash: () -> Unit) : WebViewClient() {
    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
        if (request.isInline) return null
        val url = request.url
        val ours = "${url.scheme}://${url.authority}" == container.origin
        val isImage = url.path == IMAGE_PATH || Regex("^/api/gmail/messages/[^/]+/attachments/[^/]+$").matches(url.path.orEmpty())
        if (!ours || !isImage) return refusedResource()
        return try {
            val response = container.api.openBlocking("${url.encodedPath}?${url.encodedQuery.orEmpty()}")
            val type = response.header("Content-Type").orEmpty().substringBefore(';')
            if (!response.isSuccessful || !type.startsWith("image/")) {
                response.close()
                refusedResource()
            } else {
                WebResourceResponse(type, null, response.body.byteStream())
            }
        } catch (_: IOException) {
            refusedResource()
        }
    }

    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
        if (request.hasGesture()) view.context.openExternally(request.url)
        return true
    }

    // Sans cette réponse, Android fermerait toute l'application.
    override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
        onCrash()
        return true
    }
}
