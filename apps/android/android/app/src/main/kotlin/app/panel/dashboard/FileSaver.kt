package app.panel.dashboard

import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.annotation.RequiresApi
import java.io.File
import java.io.IOException
import java.util.UUID

/** Fichier téléchargé dans le cache privé, le temps de l'enregistrer. */
class IncomingFile(val name: String, val type: String, val file: File)

/** Enregistre les fichiers dans Téléchargements. */
class FileSaver(private val context: Context) {
    fun temporary(): File = File(directory(context).apply { mkdirs() }, UUID.randomUUID().toString())

    /** Android 10+ : Téléchargements est accessible sans permission. Avant, l'utilisateur choisit l'emplacement. */
    @RequiresApi(Build.VERSION_CODES.Q)
    fun saveToDownloads(source: IncomingFile): Uri {
        val resolver = context.contentResolver
        val values = ContentValues().apply {
            put(MediaStore.Downloads.DISPLAY_NAME, source.name)
            put(MediaStore.Downloads.MIME_TYPE, source.type)
            put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
            put(MediaStore.Downloads.IS_PENDING, 1)
        }
        val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
            ?: throw IOException("Téléchargements indisponible")
        try {
            write(source, uri)
            resolver.update(uri, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
        } catch (error: IOException) {
            resolver.delete(uri, null, null)
            throw error
        }
        return uri
    }

    fun write(source: IncomingFile, uri: Uri) {
        val output = context.contentResolver.openOutputStream(uri) ?: throw IOException("Écriture impossible")
        output.use { out -> source.file.inputStream().use { it.copyTo(out) } }
        source.file.delete()
    }

    companion object {
        private fun directory(context: Context) = File(context.cacheDir, "files")

        /** Au démarrage : restes d'un enregistrement interrompu. */
        fun clear(context: Context) {
            directory(context).deleteRecursively()
        }
    }
}

object FileNames {
    private const val MAX_LENGTH = 120
    private val TYPE = Regex("^[a-z0-9.+-]+/[a-z0-9.+*-]+$")

    /** Nom sans chemin ni caractère refusé par Android, extension gardée si le nom est trop long. */
    fun clean(name: String): String {
        val safe = name.map { if (it.isISOControl() || it in "\\/:*?\"<>|") '_' else it }
            .joinToString("")
            .trim()
            .trimStart('.')
        if (safe.isEmpty()) return "fichier"
        if (safe.length <= MAX_LENGTH) return safe
        val extension = safe.substringAfterLast('.', "").take(10)
        return if (extension.isEmpty()) safe.take(MAX_LENGTH) else "${safe.take(MAX_LENGTH - extension.length - 1)}.$extension"
    }

    fun cleanType(type: String): String {
        val bare = type.substringBefore(';').trim().lowercase()
        return if (TYPE.matches(bare)) bare else "application/octet-stream"
    }
}
