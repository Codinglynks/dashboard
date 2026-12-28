package app.panel.dashboard.ui.components

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts.CreateDocument
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import app.panel.dashboard.FileNames
import app.panel.dashboard.IncomingFile
import app.panel.dashboard.R
import app.panel.dashboard.data.api.ApiException
import app.panel.dashboard.data.api.userMessage
import app.panel.dashboard.data.model.SchoolDocument
import app.panel.dashboard.domain.dateOf
import app.panel.dashboard.domain.fmtDate
import java.io.IOException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

val LocalSnackbar = compositionLocalOf { SnackbarHostState() }

/** Télécharge un fichier de Panel dans Téléchargements, puis propose de l'ouvrir. */
@Composable
fun rememberDownloader(): (path: String, name: String) -> Unit {
    val container = LocalContainer.current
    val context = LocalContext.current
    val snackbar = LocalSnackbar.current
    val pending = LocalPendingActions.current
    var waiting by remember { mutableStateOf<IncomingFile?>(null) }

    suspend fun announce(uri: Uri, type: String) {
        val answer = snackbar.showSnackbar("Fichier enregistré", "Ouvrir", duration = SnackbarDuration.Long)
        if (answer != SnackbarResult.ActionPerformed) return
        try {
            context.startActivity(
                Intent(Intent.ACTION_VIEW).setDataAndType(uri, type)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK),
            )
        } catch (_: ActivityNotFoundException) {
            snackbar.showSnackbar("Aucune application ne peut ouvrir ce fichier")
        }
    }

    // Avant Android 10, l'utilisateur choisit où enregistrer.
    val chooser = rememberLauncherForActivityResult(CreateDocument("application/octet-stream")) { uri ->
        val file = waiting ?: return@rememberLauncherForActivityResult
        waiting = null
        if (uri == null) {
            file.file.delete()
            return@rememberLauncherForActivityResult
        }
        container.scope.launch {
            try {
                withContext(Dispatchers.IO) { container.files.write(file, uri) }
                announce(uri, file.type)
            } catch (_: IOException) {
                snackbar.showSnackbar("Le fichier n’a pas pu être enregistré")
            }
        }
    }

    return remember(container, snackbar, pending) {
        { path, name ->
            container.scope.launch {
                launch { snackbar.showSnackbar("Téléchargement de $name…") }
                val target = container.files.temporary()
                try {
                    val type = FileNames.cleanType(pending.track { container.api.download(path, target) })
                    val file = IncomingFile(FileNames.clean(name), type, target)
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        val uri = withContext(Dispatchers.IO) { container.files.saveToDownloads(file) }
                        snackbar.currentSnackbarData?.dismiss()
                        announce(uri, type)
                    } else {
                        waiting = file
                        chooser.launch(file.name)
                    }
                } catch (error: ApiException) {
                    target.delete()
                    snackbar.currentSnackbarData?.dismiss()
                    snackbar.showSnackbar(error.userMessage())
                } catch (_: IOException) {
                    target.delete()
                    snackbar.currentSnackbarData?.dismiss()
                    snackbar.showSnackbar("Le fichier n’a pas pu être enregistré")
                }
            }
        }
    }
}

/** Pièce jointe ou document de l'école. */
@Composable
fun FileItem(file: SchoolDocument, place: Place, homework: Long? = null) {
    val container = LocalContainer.current
    val download = rememberDownloader()
    PanelListItem(
        file.libelle.ifBlank { "Document" },
        place = place,
        text = dateOf(file.date)?.let { fmtDate(it) },
        leading = { ShapedIcon(R.drawable.ic_attach_file) },
        trailing = { PanelIcon(R.drawable.ic_download, "Télécharger") },
        onClick = { download(container.school.filePath(file, homework), file.libelle) },
    )
}
