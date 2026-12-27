package app.panel.dashboard.update

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ApkVerifierTest {
    private val content = "contenu de l'APK".toByteArray()
    private val sha256 = ApkVerifier.sha256(content.inputStream())
    private val installed = ApkIdentity("app.panel.dashboard", 20, setOf("cle"))
    private val apk = installed.copy(versionCode = 21)
    private val manifest = UpdateManifest(
        channel = Channel.RELEASE,
        versionName = "1.2.0",
        versionCode = 21,
        size = content.size.toLong(),
        sha256 = sha256,
        notes = "",
        publishedAt = "2026-12-01T10:00:00Z",
    )

    private fun check(
        size: Long = this.manifest.size,
        sha: String = sha256,
        apk: ApkIdentity? = this.apk,
        manifest: UpdateManifest = this.manifest,
    ) = ApkVerifier.check(size, sha, apk, installed, manifest)

    @Test
    fun `calcule le SHA-256`() {
        assertEquals(
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
            ApkVerifier.sha256("abc".byteInputStream()),
        )
    }

    @Test
    fun `accepte l'APK annoncé`() = assertNull(check())

    @Test
    fun `refuse un fichier tronqué, modifié ou illisible`() {
        assertEquals(Rejection.CORRUPT, check(size = manifest.size - 1))
        assertEquals(Rejection.CORRUPT, check(sha = ApkVerifier.sha256("autre".byteInputStream())))
        assertEquals(Rejection.CORRUPT, check(apk = null))
    }

    @Test
    fun `refuse un autre paquet`() {
        assertEquals(Rejection.WRONG_PACKAGE, check(apk = apk.copy(packageName = "app.autre")))
    }

    @Test
    fun `refuse une autre signature, une signature absente ou en plus`() {
        assertEquals(Rejection.WRONG_SIGNATURE, check(apk = apk.copy(signers = setOf("autre"))))
        assertEquals(Rejection.WRONG_SIGNATURE, check(apk = apk.copy(signers = emptySet())))
        assertEquals(Rejection.WRONG_SIGNATURE, check(apk = apk.copy(signers = setOf("cle", "autre"))))
    }

    @Test
    fun `refuse une version différente du manifeste ou plus ancienne`() {
        assertEquals(Rejection.WRONG_VERSION, check(apk = apk.copy(versionCode = 22)))
        for (code in listOf(19L, 20L)) {
            assertEquals(
                Rejection.WRONG_VERSION,
                check(apk = apk.copy(versionCode = code), manifest = manifest.copy(versionCode = code)),
            )
        }
    }
}
