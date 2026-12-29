package app.panel.dashboard

import android.app.Activity
import android.os.Bundle
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.print.PageRange
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import android.print.PrintManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import java.io.ByteArrayInputStream

/** Impression du contenu d'un message par le service d'Android : ni script, ni réseau. */
class PagePrinter(private val activity: Activity) {
    /** WebView hors écran gardée en vie jusqu'à la fin de l'impression. */
    private var offscreen: WebView? = null

    fun printHtml(html: String, title: String) {
        val webView = WebView(activity)
        offscreen = webView
        webView.lockDown()
        webView.webViewClient = object : WebViewClient() {
            private var printed = false

            override fun onPageFinished(view: WebView, url: String?) {
                if (printed) return
                printed = true
                val adapter = FinishingAdapter(view.createPrintDocumentAdapter(title)) { release(view) }
                activity.getSystemService(PrintManager::class.java).print(title, adapter, PrintAttributes.Builder().build())
            }

            // Sans cette réponse, Android fermerait toute l'application.
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                release(view)
                return true
            }

            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest) =
                if (request.isInline) null else refusedResource()
        }
        webView.loadDataWithBaseURL(null, html, "text/html", "utf-8", null)
    }

    private fun release(view: WebView) {
        offscreen = null
        view.destroy()
    }
}

/** Contenu écrit par un inconnu : ni script, ni fichier de l'appareil, ni stockage. */
fun WebView.lockDown() = settings.run {
    javaScriptEnabled = false
    domStorageEnabled = false
    allowFileAccess = false
    allowContentAccess = false
    setGeolocationEnabled(false)
}

/**
 * Contenu déjà dans la page (`data:`), sans réseau. Les WebView récentes demandent aussi ainsi la page donnée à
 * `loadDataWithBaseURL` : la refuser afficherait une erreur à la place du mail.
 */
val WebResourceRequest.isInline get() = url.scheme.equals("data", ignoreCase = true)

/** Réponse vide : rien n'est demandé au réseau. Android refuse un motif avec accent et fermerait l'application. */
fun refusedResource() = WebResourceResponse("text/plain", "utf-8", 403, "Forbidden", emptyMap(), ByteArrayInputStream(ByteArray(0)))

private class FinishingAdapter(
    private val adapter: PrintDocumentAdapter,
    private val finished: () -> Unit,
) : PrintDocumentAdapter() {
    override fun onStart() = adapter.onStart()

    override fun onLayout(
        oldAttributes: PrintAttributes?,
        newAttributes: PrintAttributes?,
        cancellationSignal: CancellationSignal?,
        callback: LayoutResultCallback?,
        extras: Bundle?,
    ) = adapter.onLayout(oldAttributes, newAttributes, cancellationSignal, callback, extras)

    override fun onWrite(
        pages: Array<out PageRange>?,
        destination: ParcelFileDescriptor?,
        cancellationSignal: CancellationSignal?,
        callback: WriteResultCallback?,
    ) = adapter.onWrite(pages, destination, cancellationSignal, callback)

    override fun onFinish() {
        adapter.onFinish()
        finished()
    }
}
