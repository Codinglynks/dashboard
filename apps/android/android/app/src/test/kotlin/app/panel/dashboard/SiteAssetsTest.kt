package app.panel.dashboard

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SiteAssetsTest {
    private val files = setOf("/index.html", "/sw.js", "/assets/index-abc.js", "/headers.json", "/offline.html")

    private fun answer(path: String, method: String = "GET") = SiteRoutes.answer(method, path) { it in files }

    @Test
    fun `l'API et les envois vont sur le réseau`() {
        assertEquals(SiteAnswer.Network, answer("/api"))
        assertEquals(SiteAnswer.Network, answer("/api/auth/session"))
        assertEquals(SiteAnswer.Network, answer("/api/ecoledirecte/files/note.pdf"))
        assertEquals(SiteAnswer.Network, answer("/", "POST"))
    }

    @Test
    fun `les fichiers du site viennent de l'APK`() {
        assertEquals(SiteAnswer.File("/sw.js"), answer("/sw.js"))
        assertEquals(SiteAnswer.File("/assets/index-abc.js"), answer("/assets/index-abc.js"))
    }

    @Test
    fun `chaque page ouvre l'application`() {
        for (path in listOf("", "/", "/login", "/app/0/dashboard", "/apiculture")) {
            assertEquals(path, SiteAnswer.File("/index.html"), answer(path))
        }
    }

    @Test
    fun `un fichier absent ou privé n'est jamais remplacé par la page`() {
        for (path in listOf("/assets/ancien.js", "/assets/ancien", "/favicon.ico", "/headers.json", "/offline.html", "/../x")) {
            assertEquals(path, SiteAnswer.Missing, answer(path))
        }
    }

    @Test
    fun `types des fichiers`() {
        assertEquals("text/javascript", SiteRoutes.type("/sw.js"))
        assertEquals("font/woff2", SiteRoutes.type("/assets/inter.WOFF2"))
        assertEquals("application/octet-stream", SiteRoutes.type("/licence"))
    }

    @Test
    fun `règles d'en-têtes`() {
        val (all, sw) = HeaderRule.parse(
            """[{"path":"/*","headers":{"X-A":"1"}},{"path":"/sw.js","headers":{"Cache-Control":"no-cache"}}]""",
        )
        assertTrue(all.matches("/app/0/dashboard"))
        assertEquals(mapOf("X-A" to "1"), all.headers)
        assertTrue(sw.matches("/sw.js"))
        assertFalse(sw.matches("/sw.js.map"))
    }
}
