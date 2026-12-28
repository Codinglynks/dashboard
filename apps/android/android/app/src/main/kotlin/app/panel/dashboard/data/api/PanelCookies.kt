package app.panel.dashboard.data.api

import android.content.Context
import android.webkit.CookieManager
import androidx.core.content.edit
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl

/**
 * Session de Panel, dans le stockage privé de l'application (exclu des sauvegardes d'Android). Au premier lancement après
 * l'application en WebView, elle reprend ses cookies : l'utilisateur reste connecté.
 */
class PanelCookies(context: Context, private val origin: String) : CookieJar {
    private val preferences = context.getSharedPreferences("cookies", Context.MODE_PRIVATE)
    private val url = origin.toHttpUrl()
    private val cookies = linkedMapOf<String, Cookie>()

    init {
        if (!preferences.getBoolean(IMPORTED, false)) importFromWebView()
        for ((name, value) in preferences.all) {
            if (name == IMPORTED || value !is String) continue
            Cookie.parse(url, value)?.let { cookies[name] = it }
        }
    }

    @Synchronized
    override fun loadForRequest(url: HttpUrl): List<Cookie> {
        val now = System.currentTimeMillis()
        return cookies.values.filter { it.expiresAt > now && it.matches(url) }
    }

    @Synchronized
    override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
        if (url.host != this.url.host) return
        preferences.edit {
            for (cookie in cookies) {
                if (cookie.expiresAt <= System.currentTimeMillis()) {
                    this@PanelCookies.cookies.remove(cookie.name)
                    remove(cookie.name)
                } else {
                    this@PanelCookies.cookies[cookie.name] = cookie
                    putString(cookie.name, cookie.toString())
                }
            }
        }
    }

    @Synchronized
    fun clear() {
        cookies.clear()
        preferences.edit {
            clear()
            putBoolean(IMPORTED, true)
        }
    }

    private fun importFromWebView() {
        // Aucune WebView sur l'appareil : rien à reprendre.
        val saved = runCatching { CookieManager.getInstance().getCookie(origin) }.getOrNull().orEmpty()
        preferences.edit {
            putBoolean(IMPORTED, true)
            for ((name, value) in parseWebViewCookies(saved)) {
                // La WebView ne donne pas les attributs : ceux que pose l'API. Le serveur garde la vraie date de fin.
                val expiry = if (name.endsWith("session")) SESSION_SECONDS else CSRF_SECONDS
                putString(name, "$name=$value; Path=/; Max-Age=$expiry; Secure; HttpOnly; SameSite=Lax".persisted(url))
            }
        }
    }

    companion object {
        private const val IMPORTED = "imported"
        private const val SESSION_SECONDS = 14 * 24 * 3600
        private const val CSRF_SECONDS = 24 * 3600
        private val NAMES = setOf("__Host-session", "__Host-csrf")

        fun parseWebViewCookies(header: String): Map<String, String> = header.split(';')
            .mapNotNull { part ->
                val name = part.substringBefore('=').trim()
                val value = part.substringAfter('=', "").trim()
                if (name in NAMES && value.isNotEmpty()) name to value else null
            }
            .toMap()

        /** `Max-Age` devient une date : relu plus tard, il repartirait sinon de zéro. */
        private fun String.persisted(url: HttpUrl) = Cookie.parse(url, this).toString()
    }
}
