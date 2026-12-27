package app.panel.dashboard.update

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class UpdatePolicyTest {
    private fun manifest(channel: Channel, code: Long) = UpdateManifest(
        channel = channel,
        versionName = if (channel == Channel.NIGHTLY) "1.2.0+abcdef0" else "1.2.0",
        versionCode = code,
        size = 10,
        sha256 = "a".repeat(64),
        notes = "",
        publishedAt = "2026-12-01T10:00:00Z",
    )

    private val release = manifest(Channel.RELEASE, 20)
    private val nightly = manifest(Channel.NIGHTLY, 21)

    @Test
    fun `nightly désactivées, seules les releases comptent`() {
        assertEquals(listOf(Channel.RELEASE), UpdatePolicy.channels(nightly = false))
        assertEquals(release, UpdatePolicy.choose(listOf(release, nightly), installed = 19, nightly = false))
        assertNull(UpdatePolicy.choose(listOf(nightly), installed = 19, nightly = false))
    }

    @Test
    fun `nightly activées, la plus récente des deux canaux`() {
        assertEquals(nightly, UpdatePolicy.choose(listOf(release, nightly), installed = 19, nightly = true))
        val newerRelease = manifest(Channel.RELEASE, 22)
        assertEquals(newerRelease, UpdatePolicy.choose(listOf(newerRelease, nightly), installed = 21, nightly = true))
    }

    @Test
    fun `jamais une version égale ou plus ancienne`() {
        assertNull(UpdatePolicy.choose(listOf(release, nightly), installed = 21, nightly = true))
        assertNull(UpdatePolicy.choose(listOf(release, nightly), installed = 30, nightly = true))
        assertNull(UpdatePolicy.choose(emptyList(), installed = 1, nightly = true))
    }

    @Test
    fun `désactiver les nightly ne rétrograde pas et attend une release plus récente`() {
        val installedName = nightly.versionName
        assertNull(UpdatePolicy.choose(listOf(release, nightly), installed = 21, nightly = false))
        assertTrue(UpdatePolicy.waitsForRelease(installedName, nightly = false))
        assertFalse(UpdatePolicy.waitsForRelease(installedName, nightly = true))
        assertFalse(UpdatePolicy.waitsForRelease("1.2.0", nightly = false))
        val next = manifest(Channel.RELEASE, 22)
        assertEquals(next, UpdatePolicy.choose(listOf(next), installed = 21, nightly = false))
    }

    @Test
    fun `version exigée par Panel`() {
        assertEquals(false, UpdatePolicy.isOutdated("1.2.0", null))
        assertEquals(false, UpdatePolicy.isOutdated("1.2.0", "1.2.0"))
        assertEquals(false, UpdatePolicy.isOutdated("1.10.0", "1.9.9"))
        assertEquals(false, UpdatePolicy.isOutdated("1.2.0+abcdef0", "1.2.0"))
        assertEquals(true, UpdatePolicy.isOutdated("1.1.9+abcdef0", "1.2.0"))
        assertEquals(true, UpdatePolicy.isOutdated("1.9.9", "1.10.0"))
        // Réponse ou version illisible : personne n'est bloqué.
        assertEquals(false, UpdatePolicy.isOutdated("1.2.0", "bientôt"))
        assertEquals(false, UpdatePolicy.isOutdated("", "1.2.0"))
    }
}
