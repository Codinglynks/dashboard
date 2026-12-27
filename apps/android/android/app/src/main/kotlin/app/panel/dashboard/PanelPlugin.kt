package app.panel.dashboard

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.activity.result.ActivityResult
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.IOException

/**
 * Ce que la WebView ne sait pas faire : enregistrer un fichier, imprimer, suivre le thème. Exposé à une page
 * distante, il ne donne accès à aucun fichier existant : seulement à ceux que la page vient d'enregistrer.
 */
@CapacitorPlugin(name = "PanelApp")
class PanelPlugin : Plugin() {
    private lateinit var files: FileSaver
    private lateinit var printer: PagePrinter

    /** Fichiers enregistrés depuis l'ouverture, que « Ouvrir » peut montrer. */
    private val saved = mutableMapOf<String, Pair<Uri, String>>()

    override fun load() {
        files = FileSaver(context)
        printer = PagePrinter(activity)
    }

    @PluginMethod
    fun setTheme(call: PluginCall) {
        val mode = call.getString("mode") ?: "auto"
        activity.runOnUiThread {
            PanelTheme.set(context, mode)
            call.resolve()
        }
    }

    /** Page de Panel ouverte à côté de l'application (lien `target="_blank"` vers la même origine). */
    @PluginMethod
    fun openInBrowser(call: PluginCall) {
        val url = Uri.parse(call.getString("url").orEmpty())
        if (url.scheme != "https") return call.reject("Adresse refusée")
        startView(call, Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE))
    }

    @PluginMethod
    fun beginFile(call: PluginCall) {
        val id = files.begin(call.getString("name").orEmpty(), call.getString("type").orEmpty())
        call.resolve(JSObject().put("id", id))
    }

    @PluginMethod
    fun appendFile(call: PluginCall) {
        val id = call.getString("id").orEmpty()
        try {
            files.append(id, call.getString("data").orEmpty())
            call.resolve()
        } catch (error: IOException) {
            files.discard(id)
            call.reject(error.message)
        } catch (error: IllegalArgumentException) {
            files.discard(id)
            call.reject(error.message)
        }
    }

    /** `saved` vaut false si l'utilisateur renonce à choisir un emplacement (Android 8 et 9). */
    @PluginMethod
    fun finishFile(call: PluginCall) {
        val id = call.getString("id").orEmpty()
        try {
            val file = files.get(id)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                finished(call, id, files.saveToDownloads(id))
                return
            }
            val intent = Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType(file.type)
                .putExtra(Intent.EXTRA_TITLE, file.name)
            startActivityForResult(call, intent, "documentChosen")
        } catch (error: IOException) {
            files.discard(id)
            call.reject(error.message)
        }
    }

    @ActivityCallback
    fun documentChosen(call: PluginCall?, result: ActivityResult) {
        val id = call?.getString("id") ?: return
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) {
            files.discard(id)
            call.resolve(JSObject().put("saved", false))
            return
        }
        try {
            files.write(id, uri)
            finished(call, id, uri)
        } catch (error: IOException) {
            files.discard(id)
            call.reject(error.message)
        }
    }

    private fun finished(call: PluginCall, id: String, uri: Uri) {
        saved[id] = uri to files.get(id).type
        files.discard(id)
        call.resolve(JSObject().put("saved", true))
    }

    @PluginMethod
    fun openFile(call: PluginCall) {
        val (uri, type) = saved[call.getString("id")] ?: return call.reject("Fichier inconnu")
        val view = Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, type)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        startView(call, view)
    }

    private fun startView(call: PluginCall, intent: Intent) {
        try {
            activity.startActivity(intent)
            call.resolve()
        } catch (_: ActivityNotFoundException) {
            call.reject("Aucune application ne peut ouvrir ce fichier.", "NO_APP")
        }
    }

    @PluginMethod
    fun printPage(call: PluginCall) {
        activity.runOnUiThread { printer.printPage(bridge.webView, title(call)) { call.resolve() } }
    }

    @PluginMethod
    fun printHtml(call: PluginCall) {
        val html = call.getString("html").orEmpty()
        activity.runOnUiThread { printer.printHtml(html, title(call)) { call.resolve() } }
    }

    private fun title(call: PluginCall) = call.getString("title")?.ifBlank { null } ?: "Panel"
}
