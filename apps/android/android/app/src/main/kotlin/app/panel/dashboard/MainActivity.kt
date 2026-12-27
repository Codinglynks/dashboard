package app.panel.dashboard

import android.graphics.Color
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.webkit.ServiceWorkerClient
import android.webkit.ServiceWorkerController
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import app.panel.dashboard.push.PushPlugin
import app.panel.dashboard.update.RequiredUpdate
import app.panel.dashboard.update.UpdatePlugin
import com.getcapacitor.Bridge
import com.getcapacitor.BridgeActivity
import com.getcapacitor.BridgeWebViewClient
import com.getcapacitor.WebViewListener

class MainActivity : BridgeActivity() {
    private var pageVisible = false

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen().setKeepOnScreenCondition { !pageVisible }
        Handler(Looper.getMainLooper()).postDelayed({ pageVisible = true }, SPLASH_TIMEOUT_MS)
        registerPlugin(PanelPlugin::class.java)
        registerPlugin(UpdatePlugin::class.java)
        registerPlugin(PushPlugin::class.java)
        bridgeBuilder.addWebViewListener(
            object : WebViewListener() {
                override fun onPageCommitVisible(view: WebView, url: String) {
                    pageVisible = true
                }
            },
        )
        val site = SiteAssets(this)
        // Avant tout chargement : `/sw.js` et les requêtes du service worker ne passent pas par la WebView.
        ServiceWorkerController.getInstance().setServiceWorkerClient(PanelServiceWorkerClient(site))
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        RequiredUpdate.watch(this) { outdated -> if (outdated) RequiredUpdate.show(this) }
        // Pas de bridge : aucune WebView sur l'appareil, Capacitor affiche alors son propre message.
        val bridge = bridge ?: return
        // Le fond de la fenêtre, au thème de Panel, reste visible tant que la page n'est pas dessinée.
        bridge.webView.setBackgroundColor(Color.TRANSPARENT)
        bridge.setWebViewClient(PanelWebViewClient(bridge, site))
        // Capacitor a déjà demandé la page, avec son propre client : elle viendrait du site en ligne.
        if (bridge.isMinimumWebViewInstalled) {
            bridge.webView.stopLoading()
            bridge.webView.loadUrl(bridge.appUrl)
        }
    }

    private companion object {
        const val SPLASH_TIMEOUT_MS = 5000L
    }
}

/**
 * Le site vient de l'APK ([SiteAssets]). Capacitor sert aussi les fichiers privés de l'application à la page sous
 * `/_capacitor_…` : ces chemins, inutilisés, sont fermés.
 */
private class PanelWebViewClient(bridge: Bridge, private val site: SiteAssets) : BridgeWebViewClient(bridge) {
    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
        if (request.url.path.orEmpty().startsWith("/_capacitor_")) return SiteAssets.missing()
        return site.respond(request) ?: super.shouldInterceptRequest(view, request)
    }
}

private class PanelServiceWorkerClient(private val site: SiteAssets) : ServiceWorkerClient() {
    override fun shouldInterceptRequest(request: WebResourceRequest): WebResourceResponse? = site.respond(request)
}
