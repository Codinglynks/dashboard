package app.panel.dashboard.update

import android.content.Context
import com.getcapacitor.CapConfig
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import javax.net.ssl.HttpsURLConnection

/** Lit les mises à jour sur le site de production, sans cookie ni redirection. */
class UpdateClient(context: Context) {
    /** Dans capacitor.config.json, à part de `server.url` : une nightly affiche un autre site. */
    private val origin = CapConfig.loadDefault(context).getPluginConfiguration("PanelUpdate").getString("origin")

    /** Null si rien n'est publié sur ce canal. */
    fun manifest(channel: Channel): UpdateManifest? = open("/api/app/android/${channel.path}") { code, body ->
        when (code) {
            HttpURLConnection.HTTP_OK -> {
                val json = body().use { it.readNBytesCompat(MAX_MANIFEST_BYTES) }.toString(Charsets.UTF_8)
                UpdateManifest.parse(json, channel) ?: throw IOException("Manifeste invalide")
            }
            HttpURLConnection.HTTP_NOT_FOUND -> null
            else -> throw IOException("Réponse $code")
        }
    }

    fun download(manifest: UpdateManifest, read: (InputStream) -> Unit) = open(manifest.apkPath) { code, body ->
        if (code != HttpURLConnection.HTTP_OK) throw IOException("Réponse $code")
        body().use(read)
    }

    private fun <T> open(path: String, use: (code: Int, body: () -> InputStream) -> T): T {
        val connection = URL(origin + path).openConnection() as HttpsURLConnection
        connection.connectTimeout = 15_000
        connection.readTimeout = 30_000
        connection.instanceFollowRedirects = false
        connection.useCaches = false
        try {
            return use(connection.responseCode) { connection.inputStream }
        } finally {
            connection.disconnect()
        }
    }

    private companion object {
        const val MAX_MANIFEST_BYTES = 64 * 1024
    }
}

/** `InputStream.readNBytes` n'existe qu'à partir d'Android 13. */
private fun InputStream.readNBytesCompat(limit: Int): ByteArray {
    val buffer = ByteArray(limit)
    var total = 0
    while (total < limit) {
        val read = read(buffer, total, limit - total)
        if (read < 0) break
        total += read
    }
    return buffer.copyOf(total)
}
