package app.panel.dashboard

import android.annotation.SuppressLint
import android.app.Activity
import android.os.Bundle
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.print.PageRange
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import android.print.PrintManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebView
import android.webkit.WebViewClient

/** Impression par le service d'Android : `window.print()` ne fait rien dans une WebView. */
class PagePrinter(private val activity: Activity) {
    /** WebView hors écran gardée en vie jusqu'à la fin de l'impression. */
    private var offscreen: WebView? = null

    /** Page affichée, avec ses styles d'impression. `onFinish` est appelé quand l'écran d'impression est fermé. */
    fun printPage(webView: WebView, title: String, onFinish: () -> Unit) {
        val adapter = webView.createPrintDocumentAdapter(title)
        activity.getSystemService(PrintManager::class.java)
            .print(title, FinishingAdapter(adapter, onFinish), PrintAttributes.Builder().build())
    }

    /** Contenu d'un message : ni script ni réseau, comme la page qui l'affiche. */
    @SuppressLint("SetJavaScriptEnabled")
    fun printHtml(html: String, title: String, onFinish: () -> Unit) {
        val webView = WebView(activity)
        offscreen = webView
        webView.settings.apply {
            javaScriptEnabled = false
            blockNetworkLoads = true
            allowFileAccess = false
            allowContentAccess = false
        }
        webView.webViewClient = object : WebViewClient() {
            private var printed = false

            override fun onPageFinished(view: WebView, url: String?) {
                if (printed) return
                printed = true
                printPage(view, title) {
                    offscreen = null
                    view.destroy()
                    onFinish()
                }
            }

            // Sans cette réponse, Android fermerait toute l'application.
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                offscreen = null
                view.destroy()
                onFinish()
                return true
            }
        }
        webView.loadDataWithBaseURL(null, html, "text/html", "utf-8", null)
    }
}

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
