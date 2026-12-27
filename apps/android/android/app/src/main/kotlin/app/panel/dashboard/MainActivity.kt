package app.panel.dashboard

import android.graphics.Color
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import app.panel.dashboard.push.PushPlugin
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
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        // Pas de bridge : aucune WebView sur l'appareil, Capacitor affiche alors son propre message.
        val bridge = bridge ?: return
        // Le fond de la fenêtre, au thème de Panel, reste visible tant que la page n'est pas dessinée.
        bridge.webView.setBackgroundColor(Color.TRANSPARENT)
        bridge.setWebViewClient(PanelWebViewClient(bridge))
    }

    private companion object {
        const val SPLASH_TIMEOUT_MS = 5000L
    }
}

/**
 * Capacitor sert les fichiers privés de l'application à la page sous `/_capacitor_…`. La page étant distante et ces
 * chemins inutilisés, ils sont fermés.
 */
private class PanelWebViewClient(bridge: Bridge) : BridgeWebViewClient(bridge) {
    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
        if (request.url.path.orEmpty().startsWith("/_capacitor_")) {
            return WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), null)
        }
        return super.shouldInterceptRequest(view, request)
    }
}
