package app.panel.dashboard.update

import android.content.Context
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.content.pm.Signature
import android.os.Build
import androidx.core.content.pm.PackageInfoCompat
import java.io.File
import java.io.InputStream
import java.security.MessageDigest

enum class Rejection { CORRUPT, WRONG_PACKAGE, WRONG_SIGNATURE, WRONG_VERSION }

data class ApkIdentity(val packageName: String, val versionCode: Long, val signers: Set<String>)

/** Contrôles faits avant d'installer un APK ; Android refait ceux de la signature et de la version à l'installation. */
object ApkVerifier {
    fun check(
        actualSize: Long,
        actualSha256: String,
        apk: ApkIdentity?,
        installed: ApkIdentity,
        manifest: UpdateManifest,
    ): Rejection? = when {
        actualSize != manifest.size || actualSha256 != manifest.sha256 || apk == null -> Rejection.CORRUPT
        apk.packageName != installed.packageName -> Rejection.WRONG_PACKAGE
        apk.signers.isEmpty() || apk.signers != installed.signers -> Rejection.WRONG_SIGNATURE
        apk.versionCode != manifest.versionCode || apk.versionCode <= installed.versionCode -> Rejection.WRONG_VERSION
        else -> null
    }

    fun sha256(input: InputStream): String {
        val digest = MessageDigest.getInstance("SHA-256")
        val buffer = ByteArray(DEFAULT_BUFFER_SIZE)
        while (true) {
            val read = input.read(buffer)
            if (read < 0) break
            digest.update(buffer, 0, read)
        }
        return digest.digest().toHex()
    }

    fun readApk(context: Context, file: File): ApkIdentity? {
        val packages = context.packageManager
        val modern = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            packages.getPackageArchiveInfo(file.path, PackageManager.GET_SIGNING_CERTIFICATES)?.identity()
        } else {
            null
        }
        // Avant Android 11, `signingInfo` peut manquer pour un APK non installé : l'ancienne lecture prend le relais.
        if (modern != null && modern.signers.isNotEmpty()) return modern
        @Suppress("DEPRECATION")
        return packages.getPackageArchiveInfo(file.path, PackageManager.GET_SIGNATURES)?.identity()
    }

    fun readInstalled(context: Context): ApkIdentity {
        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            PackageManager.GET_SIGNING_CERTIFICATES
        } else {
            @Suppress("DEPRECATION")
            PackageManager.GET_SIGNATURES
        }
        return context.packageManager.getPackageInfo(context.packageName, flags).identity()
    }

    private fun PackageInfo.identity() =
        ApkIdentity(packageName, PackageInfoCompat.getLongVersionCode(this), certificates().map { it.fingerprint() }.toSet())

    private fun PackageInfo.certificates(): List<Signature> {
        val current = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) signingInfo?.apkContentsSigners else null
        @Suppress("DEPRECATION")
        return (current ?: signatures).orEmpty().filterNotNull()
    }

    private fun Signature.fingerprint() = sha256(toByteArray().inputStream())
}

fun ByteArray.toHex(): String = joinToString("") { "%02x".format(it) }
