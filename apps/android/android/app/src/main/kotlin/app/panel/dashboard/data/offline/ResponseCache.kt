package app.panel.dashboard.data.offline

import java.io.File
import java.io.IOException
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

class SavedResponse(val at: Long, val body: String)

/** Dernière réponse de chaque lecture, dans le stockage privé. Vidé à la déconnexion et au changement de compte. */
class ResponseCache(private val directory: File) {
    private val cleared = AtomicInteger()

    /** Change à chaque vidage : une réponse demandée avant n'est plus enregistrée après. */
    val generation get() = cleared.get()

    suspend fun read(path: String): SavedResponse? = withContext(Dispatchers.IO) {
        try {
            val text = file(path).readText()
            SavedResponse(text.substringBefore('\n').toLong(), text.substringAfter('\n'))
        } catch (_: IOException) {
            null
        } catch (_: NumberFormatException) {
            null
        }
    }

    suspend fun write(path: String, body: String, generation: Int): Unit = withContext(Dispatchers.IO) {
        try {
            directory.mkdirs()
            val temporary = File.createTempFile("response", null, directory)
            temporary.writeText("${System.currentTimeMillis()}\n$body")
            synchronized(cleared) {
                if (generation != cleared.get() || !temporary.renameTo(file(path))) temporary.delete()
            }
        } catch (_: IOException) {
            // Stockage plein : la donnée reste affichée, sans copie hors ligne.
        }
    }

    fun clear() = synchronized(cleared) {
        cleared.incrementAndGet()
        directory.deleteRecursively()
        Unit
    }

    private fun file(path: String): File {
        val digest = MessageDigest.getInstance("SHA-256").digest(path.toByteArray())
        return File(directory, digest.joinToString("") { "%02x".format(it) })
    }
}
