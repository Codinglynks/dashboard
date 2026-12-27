package app.panel.dashboard.update

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.ConnectivityManager
import android.os.Build
import app.panel.dashboard.BuildConfig
import app.panel.dashboard.Foreground
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock

data class UpdateState(
    val status: Status,
    val installed: String,
    val nightly: Boolean,
    val waitsForRelease: Boolean,
    val candidate: UpdateManifest?,
    val downloaded: Long,
    val failure: Failure?,
    val lastCheck: Long,
    val canInstall: Boolean,
)

/**
 * Recherche, téléchargement, vérification et installation d'une mise à jour. L'APK reste dans le cache privé et n'y
 * survit ni à un échec, ni à une annulation, ni à l'installation. Une seule opération à la fois (`lock`).
 */
class UpdateEngine private constructor(private val context: Context) {
    private val store = UpdateStore(context)
    private val notifications = UpdateNotifications(context)
    private val lock = ReentrantLock()
    private val directory = File(context.cacheDir, "updates")
    private val installed by lazy { ApkVerifier.readInstalled(context) }
    private val installedName by lazy {
        context.packageManager.getPackageInfo(context.packageName, 0).versionName.orEmpty()
    }

    @Volatile
    private var downloaded = 0L

    /** Prévenus à chaque changement : l'écran de mise à jour et la fenêtre qui la propose. */
    val listeners = CopyOnWriteArraySet<() -> Unit>()

    fun state() = UpdateState(
        status = store.status,
        installed = installedName,
        nightly = store.nightly,
        waitsForRelease = UpdatePolicy.waitsForRelease(installedName, store.nightly),
        candidate = store.candidate,
        downloaded = downloaded,
        failure = store.failure,
        lastCheck = store.lastCheck,
        canInstall = canInstall(),
    )

    fun canInstall(): Boolean = context.packageManager.canRequestPackageInstalls()

    /** Panel exige une version plus récente (Admin). Un APK d'essai n'a pas de version publiée : jamais bloqué. */
    fun isOutdated(): Boolean = !BuildConfig.DEBUG && UpdatePolicy.isOutdated(installedName, store.minimum)

    /** Relit la version exigée ; sans réponse du serveur, la dernière connue reste valable. */
    fun refreshMinimum() {
        try {
            store.minimum = client.minimum()
        } catch (_: IOException) {
            return
        }
        notifyListeners()
    }

    /** Au démarrage du processus : range ce qu'un arrêt a interrompu, et supprime l'APK d'une version installée. */
    fun recover() {
        val current = installed.versionCode
        val previous = store.lastVersion
        store.lastVersion = current
        abandonSession()
        store.status = settledStatus()
        if (previous != 0L && previous != current) {
            store.failure = null
            notifications.installed(installedName)
        }
    }

    /**
     * Cherche une mise à jour et la télécharge. Renvoie false si le réseau a manqué : le travail en arrière-plan
     * réessaie alors plus tard.
     */
    fun check(manual: Boolean, isStopped: () -> Boolean): Boolean = lock.withLock {
        if (store.status == Status.INSTALLING || store.status == Status.CONFIRMING) return true
        val before = settledStatus()
        if (manual) store.failure = null
        change(Status.CHECKING)

        val answers = UpdatePolicy.channels(store.nightly).map { runCatching { client.manifest(it) } }
        val next = UpdatePolicy.choose(answers.mapNotNull { it.getOrNull() }, installed.versionCode, store.nightly)
        if (isStopped()) {
            change(before)
            return true
        }
        if (next == null) {
            if (answers.any { it.isFailure }) {
                if (manual) store.failure = Failure.NETWORK
                change(before)
                return false
            }
            directory.deleteRecursively()
            store.candidate = null
            store.lastCheck = System.currentTimeMillis()
            change(Status.IDLE)
            return true
        }

        store.lastCheck = System.currentTimeMillis()
        if (before == Status.READY && store.candidate?.sha256 == next.sha256) {
            change(Status.READY)
            return true
        }
        directory.deleteRecursively()
        val isNew = store.candidate?.versionCode != next.versionCode
        if (isNew) store.failure = null
        store.candidate = next
        if (!manual && (store.skippedVersion == next.versionCode || savesData())) {
            change(Status.AVAILABLE)
            if (isNew) notifications.available(next)
            return true
        }
        return download(next, manual, isStopped)
    }

    private fun download(manifest: UpdateManifest, manual: Boolean, isStopped: () -> Boolean): Boolean {
        downloaded = 0
        change(Status.DOWNLOADING)
        val quiet = manual && Foreground.visible
        if (!quiet) notifications.downloading(manifest, 0)
        directory.mkdirs()
        val partial = File(directory, "${manifest.versionCode}.part")
        val digest = MessageDigest.getInstance("SHA-256")
        var shown = 0
        try {
            client.download(manifest) { input ->
                partial.outputStream().use { output ->
                    val buffer = ByteArray(64 * 1024)
                    while (!isStopped()) {
                        val read = input.read(buffer)
                        // Plus long qu'annoncé : inutile de continuer, la vérification échouera.
                        if (read < 0 || downloaded > manifest.size) break
                        output.write(buffer, 0, read)
                        digest.update(buffer, 0, read)
                        downloaded += read
                        val percent = (downloaded * 100 / manifest.size).toInt()
                        if (percent >= shown + 5) {
                            shown = percent
                            notifyListeners()
                            if (!quiet) notifications.downloading(manifest, percent)
                        }
                    }
                }
            }
        } catch (_: IOException) {
            val full = directory.usableSpace < manifest.size
            return abandonDownload(if (full) Failure.STORAGE else Failure.NETWORK, manual, retry = !full)
        }
        if (isStopped()) return abandonDownload(null, manual, retry = false)

        val rejection = ApkVerifier.check(
            actualSize = partial.length(),
            actualSha256 = digest.digest().toHex(),
            apk = ApkVerifier.readApk(context, partial),
            installed = installed,
            manifest = manifest,
        )
        if (rejection != null) {
            // Contenu refusé : le même fichier serait refusé à chaque nouvel essai automatique.
            store.skippedVersion = manifest.versionCode
            abandonDownload(if (rejection == Rejection.CORRUPT) Failure.CORRUPT else Failure.REJECTED, manual, false)
            if (!quiet) notifications.failed(manifest)
            return true
        }
        if (!partial.renameTo(apkFile(manifest))) return abandonDownload(Failure.STORAGE, manual, retry = false)
        change(Status.READY)
        if (quiet) notifications.cancel() else notifications.ready(manifest)
        return true
    }

    private fun abandonDownload(failure: Failure?, manual: Boolean, retry: Boolean): Boolean {
        directory.deleteRecursively()
        notifications.cancel()
        if (manual || failure != Failure.NETWORK) store.failure = failure
        change(Status.AVAILABLE)
        return !retry
    }

    /** En arrière-plan, seulement si Android peut se passer de confirmation ; sinon la notification suffit. */
    fun installInBackground() {
        val silent = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && canInstall()
        if (silent && store.status == Status.READY && !Foreground.visible) install()
    }

    /**
     * Remet l'APK à PackageInstaller. Le SHA-256 est recalculé pendant la copie : ce qui est installé est bien ce qui a
     * été vérifié. Le résultat arrive dans [onInstallResult] ; en cas de succès, Android ferme l'application.
     */
    fun install(): Unit = lock.withLock {
        val manifest = store.candidate ?: return
        if (store.status != Status.READY && store.status != Status.CONFIRMING) return
        if (!canInstall()) return
        abandonSession()
        store.failure = null
        change(Status.INSTALLING)
        val installer = context.packageManager.packageInstaller
        try {
            val id = installer.createSession(sessionParams(manifest))
            store.sessionId = id
            installer.openSession(id).use { session ->
                val digest = MessageDigest.getInstance("SHA-256")
                apkFile(manifest).inputStream().use { input ->
                    session.openWrite("panel.apk", 0, manifest.size).use { output ->
                        val buffer = ByteArray(64 * 1024)
                        while (true) {
                            val read = input.read(buffer)
                            if (read < 0) break
                            output.write(buffer, 0, read)
                            digest.update(buffer, 0, read)
                        }
                        session.fsync(output)
                    }
                }
                if (digest.digest().toHex() != manifest.sha256) return installFailed(manifest, Failure.CORRUPT)
                session.commit(resultIntent(id).intentSender)
            }
        } catch (_: IOException) {
            installFailed(manifest, Failure.STORAGE)
        } catch (_: SecurityException) {
            // Autorisation « Installer des applis inconnues » retirée entre-temps.
            installFailed(manifest, Failure.INSTALL)
        }
    }

    private fun sessionParams(manifest: UpdateManifest) =
        PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(context.packageName)
            setSize(manifest.size)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
            }
        }

    private fun resultIntent(sessionId: Int): PendingIntent {
        val intent = Intent(context, InstallReceiver::class.java).setPackage(context.packageName)
        // Android y ajoute le résultat : l'intention doit rester modifiable (elle vise un receveur non exporté).
        val mutable = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
        return PendingIntent.getBroadcast(context, sessionId, intent, mutable or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    /** Réponse de PackageInstaller. Celle d'une session déjà remplacée ou abandonnée est ignorée. */
    fun onInstallResult(sessionId: Int, status: Int, confirmation: Intent?): Unit = lock.withLock {
        if (sessionId != store.sessionId) return
        val manifest = store.candidate ?: return
        when (status) {
            PackageInstaller.STATUS_PENDING_USER_ACTION ->
                if (Foreground.visible && confirmation != null) {
                    change(Status.CONFIRMING)
                    context.startActivity(confirmation.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                } else {
                    // Android n'ouvre pas de fenêtre depuis l'arrière-plan : l'utilisateur reprendra dans Panel.
                    abandonSession()
                    change(Status.READY)
                    notifications.ready(manifest)
                }
            PackageInstaller.STATUS_SUCCESS -> {
                store.sessionId = NO_SESSION
                directory.deleteRecursively()
            }
            PackageInstaller.STATUS_FAILURE_ABORTED -> installFailed(manifest, Failure.CANCELLED)
            PackageInstaller.STATUS_FAILURE_STORAGE -> installFailed(manifest, Failure.STORAGE)
            else -> installFailed(manifest, Failure.INSTALL)
        }
    }

    private fun installFailed(manifest: UpdateManifest, failure: Failure) {
        abandonSession()
        directory.deleteRecursively()
        store.skippedVersion = manifest.versionCode
        store.failure = failure
        change(Status.AVAILABLE)
        if (failure == Failure.CANCELLED || Foreground.visible) notifications.cancel() else notifications.failed(manifest)
    }

    /** Une nightly déjà téléchargée est abandonnée si l'option est retirée ; la version installée ne change pas. */
    fun setNightly(enabled: Boolean) {
        store.nightly = enabled
        notifyListeners()
    }

    private fun abandonSession() {
        val id = store.sessionId
        store.sessionId = NO_SESSION
        if (id == NO_SESSION) return
        try {
            context.packageManager.packageInstaller.abandonSession(id)
        } catch (_: SecurityException) {
            // Session déjà terminée.
        }
    }

    /** État sans opération en cours. L'APK n'est gardé que s'il est complet et toujours à installer. */
    private fun settledStatus(): Status {
        val candidate = store.candidate
            ?.takeIf { UpdatePolicy.choose(listOf(it), installed.versionCode, store.nightly) != null }
        if (candidate != null && store.status == Status.READY && apkFile(candidate).length() == candidate.size) {
            return Status.READY
        }
        directory.deleteRecursively()
        store.candidate = candidate
        return if (candidate == null) Status.IDLE else Status.AVAILABLE
    }

    /** « Économiseur de données » actif pour Panel : rien n'est téléchargé d'office sur un réseau limité. */
    private fun savesData(): Boolean {
        val network = context.getSystemService(ConnectivityManager::class.java)
        return network.isActiveNetworkMetered &&
            network.restrictBackgroundStatus == ConnectivityManager.RESTRICT_BACKGROUND_STATUS_ENABLED
    }

    private fun apkFile(manifest: UpdateManifest) = File(directory, "${manifest.versionCode}.apk")

    private fun change(status: Status) {
        store.status = status
        notifyListeners()
    }

    private fun notifyListeners() = listeners.forEach { it() }

    private val client by lazy { UpdateClient() }

    companion object {
        private const val NO_SESSION = -1

        @Volatile
        private var instance: UpdateEngine? = null

        fun get(context: Context): UpdateEngine = instance ?: synchronized(this) {
            instance ?: UpdateEngine(context.applicationContext).also { instance = it }
        }
    }
}
