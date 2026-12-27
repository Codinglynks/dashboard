package app.panel.dashboard

import android.content.Context
import android.content.res.AssetManager
import android.net.Uri
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import com.getcapacitor.CapConfig
import java.io.ByteArrayInputStream
import java.io.IOException
import java.io.InputStream
import org.json.JSONArray

/** Réponse à une requête vers l'adresse de Panel. */
sealed interface SiteAnswer {
    /** L'API : la requête part sur le réseau. */
    data object Network : SiteAnswer
    data object Missing : SiteAnswer
    data class File(val path: String) : SiteAnswer
}

/** Même partage que le Worker du site (apps/web/worker/index.ts) : `/api` au serveur, le reste aux fichiers. */
object SiteRoutes {
    private const val INDEX = "/index.html"

    /** Fichiers de l'APK qui ne font pas partie du site. */
    private val PRIVATE = setOf("/headers.json", "/offline.html")

    private val TYPES = mapOf(
        "html" to "text/html",
        "js" to "text/javascript",
        "css" to "text/css",
        "json" to "application/json",
        "svg" to "image/svg+xml",
        "png" to "image/png",
        "webp" to "image/webp",
        "ico" to "image/x-icon",
        "woff" to "font/woff",
        "woff2" to "font/woff2",
        "txt" to "text/plain",
    )

    fun answer(method: String, path: String, exists: (String) -> Boolean): SiteAnswer = when {
        path == "/api" || path.startsWith("/api/") || method != "GET" -> SiteAnswer.Network
        path.isEmpty() || path == "/" -> SiteAnswer.File(INDEX)
        path in PRIVATE || ".." in path -> SiteAnswer.Missing
        exists(path) -> SiteAnswer.File(path)
        path.startsWith("/assets/") || '.' in path.substringAfterLast('/') -> SiteAnswer.Missing
        // Page de l'application : routeur côté client.
        else -> SiteAnswer.File(INDEX)
    }

    fun type(path: String): String =
        TYPES[path.substringAfterLast('.', "").lowercase()] ?: "application/octet-stream"
}

/** Règle de `headers.json` (scripts/site-headers.mjs) : `/sw.js`, ou tout ce qui suit un `*` final. */
data class HeaderRule(val path: String, val headers: Map<String, String>) {
    fun matches(target: String) =
        if (path.endsWith('*')) target.startsWith(path.dropLast(1)) else target == path

    companion object {
        fun parse(json: String): List<HeaderRule> {
            val rules = JSONArray(json)
            return List(rules.length()) { index ->
                val rule = rules.getJSONObject(index)
                val headers = rule.getJSONObject("headers")
                HeaderRule(rule.getString("path"), headers.keys().asSequence().associateWith(headers::getString))
            }
        }
    }
}

/**
 * Site embarqué dans l'APK, servi à l'adresse du site en ligne (`server.url`) : la page garde ainsi la même origine que
 * l'API (cookies, CSRF, service worker). Seules les requêtes `/api` vont sur le réseau (docs/android.md).
 */
class SiteAssets(context: Context) {
    private val assets: AssetManager = context.applicationContext.assets
    private val origin: Uri = Uri.parse(CapConfig.loadDefault(context).serverUrl)
    private val rules by lazy {
        HeaderRule.parse(assets.open("$ROOT/headers.json").bufferedReader().use { it.readText() })
    }

    /** Null : la requête n'est pas pour le site embarqué. */
    fun respond(request: WebResourceRequest): WebResourceResponse? {
        val url = request.url
        if (url.scheme != origin.scheme || url.authority != origin.authority) return null
        val path = url.path.orEmpty()
        return when (val answer = SiteRoutes.answer(request.method, path, ::exists)) {
            SiteAnswer.Network -> null
            SiteAnswer.Missing -> missing()
            is SiteAnswer.File -> {
                val headers = rules.filter { it.matches(path) }.flatMap { it.headers.entries }
                    .associate { it.key to it.value }
                val type = SiteRoutes.type(answer.path)
                val file = open(answer.path) ?: return missing()
                WebResourceResponse(type, "utf-8", 200, "OK", headers, file)
            }
        }
    }

    private fun exists(path: String) = open(path)?.use { true } ?: false

    private fun open(path: String): InputStream? = try {
        assets.open(ROOT + path)
    } catch (_: IOException) {
        null
    }

    companion object {
        private const val ROOT = "public"

        fun missing() = WebResourceResponse(
            "text/plain",
            "utf-8",
            404,
            "Not Found",
            mapOf("Cache-Control" to "no-store"),
            ByteArrayInputStream(ByteArray(0)),
        )
    }
}
