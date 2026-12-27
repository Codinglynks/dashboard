package app.panel.dashboard.update

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class UpdateManifestTest {
    private val json = """
        {"channel":"nightly","versionName":"1.2.1-nightly.abcdef0","versionCode":58,"size":4000000,
        "sha256":"${"b".repeat(64)}","notes":"- Corriger","publishedAt":"2026-12-01T10:00:00.000Z"}
    """.trimIndent()

    private fun with(key: String, value: Any) = JSONObject(json).put(key, value).toString()

    @Test
    fun `lit un manifeste et le conserve à l'identique`() {
        val manifest = UpdateManifest.parse(json, Channel.NIGHTLY)!!
        assertEquals(58, manifest.versionCode)
        assertEquals("/api/app/android/nightly/58.apk", manifest.apkPath)
        assertEquals(manifest, UpdateManifest.parse(manifest.toJson().toString()))
    }

    @Test
    fun `refuse le manifeste d'un autre canal`() {
        assertNull(UpdateManifest.parse(json, Channel.RELEASE))
        assertNull(UpdateManifest.parse(with("channel", "beta")))
    }

    @Test
    fun `refuse un manifeste incomplet ou incohérent`() {
        assertNull(UpdateManifest.parse("<!doctype html>"))
        assertNull(UpdateManifest.parse("{}"))
        assertNull(UpdateManifest.parse(with("sha256", "abc")))
        assertNull(UpdateManifest.parse(with("versionCode", 0)))
        assertNull(UpdateManifest.parse(with("versionName", "../../x")))
        assertNull(UpdateManifest.parse(with("size", 0)))
        assertNull(UpdateManifest.parse(with("size", UpdateManifest.MAX_SIZE + 1)))
    }
}
