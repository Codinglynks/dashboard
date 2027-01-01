package app.panel.dashboard.data

import android.app.Application
import android.content.Context
import android.webkit.CookieManager
import androidx.test.core.app.ApplicationProvider
import app.panel.dashboard.AppContainer
import app.panel.dashboard.data.api.ApiException
import app.panel.dashboard.data.api.PanelApi
import app.panel.dashboard.data.api.PanelCookies
import app.panel.dashboard.data.model.Ok
import app.panel.dashboard.data.model.TaskStatus
import app.panel.dashboard.data.model.TasksResponse
import app.panel.dashboard.data.offline.OfflinePolicy
import app.panel.dashboard.data.offline.Pending
import app.panel.dashboard.data.offline.ResponseCache
import app.panel.dashboard.data.model.School
import java.io.File
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonObject
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = Application::class)
class PanelApiTest {
    private val server = MockWebServer()
    private lateinit var container: AppContainer
    private val api get() = container.api

    @Before
    fun start() {
        server.start()
        container = AppContainer(ApplicationProvider.getApplicationContext(), server.url("/").toString().trimEnd('/'))
    }

    @After
    fun stop() = server.close()

    private fun answer(code: Int, body: String, vararg headers: Pair<String, String>) = server.enqueue(
        MockResponse.Builder().code(code).body(body).apply { headers.forEach { (k, v) -> addHeader(k, v) } }.build(),
    )

    private fun error(code: String) = """{"error":{"code":"$code","message":"Refusé"}}"""

    @Test
    fun `jeton CSRF perime - un seul nouvel essai`() = runBlocking {
        api.setCsrf("ancien")
        answer(403, error("csrf"))
        answer(200, """{"csrfToken":"neuf"}""")
        answer(200, """{"ok":true}""")
        api.post<Ok>("/api/tasks")
        val first = server.takeRequest()
        assertEquals("ancien", first.headers["X-CSRF-Token"])
        assertEquals("1", first.headers["X-Panel-Privacy-Consent"])
        assertEquals("/api/auth/csrf", server.takeRequest().url.encodedPath)
        assertEquals("neuf", server.takeRequest().headers["X-CSRF-Token"])
    }

    private fun attestingApi(certify: suspend (String) -> String?) = PanelApi(
        container.origin,
        OkHttpClient(),
        ResponseCache(File(container.context.filesDir, "attestation")),
        container.connectivity,
        container.scope,
        certify,
    ).apply { setCsrf("a") }

    @Test
    fun `connexion avec l attestation du defi, gardee si le jeton CSRF est perime`() = runBlocking {
        answer(200, """{"challenge":"defi"}""")
        answer(403, error("csrf"))
        answer(200, """{"csrfToken":"neuf"}""")
        answer(200, """{"ok":true}""")
        attestingApi { "certifie-$it" }.postAttested<Ok>("/api/auth/login", JsonObject(emptyMap()))
        assertEquals("/api/auth/app-challenge", server.takeRequest().url.encodedPath)
        assertEquals("certifie-defi", server.takeRequest().headers["X-Panel-Attestation"])
        server.takeRequest()
        assertEquals("certifie-defi", server.takeRequest().headers["X-Panel-Attestation"])
    }

    @Test
    fun `connexion sans attestation si elle n est pas demandee ou impossible`() = runBlocking {
        for (challenge in listOf("null", "\"defi\"")) {
            answer(200, """{"challenge":$challenge}""")
            answer(200, """{"ok":true}""")
            attestingApi { null }.postAttested<Ok>("/api/auth/login", JsonObject(emptyMap()))
            server.takeRequest()
            assertNull(server.takeRequest().headers["X-Panel-Attestation"])
        }
    }

    @Test
    fun `mot de passe redemande puis requete renvoyee`() = runBlocking {
        api.setCsrf("a")
        var asked = 0
        api.onPasswordRequired = { asked++; true }
        answer(403, error("password_confirmation_required"))
        answer(200, """{"ok":true}""")
        api.post<Ok>("/api/account/totp/disable")
        assertEquals(1, asked)
        assertEquals(2, server.requestCount)
    }

    @Test
    fun `Panel Admin verrouille - code redemande puis requete renvoyee`() = runBlocking {
        api.setCsrf("a")
        var asked = 0
        api.onAdminCodeRequired = { ++asked == 1 }
        answer(403, error("admin_locked"))
        answer(200, """{"ok":true}""")
        api.post<Ok>("/api/admin/refresh")
        assertEquals(1, asked)
        assertEquals(2, server.requestCount)
        // Code non donné : le refus reste, sans autre essai.
        answer(403, error("admin_locked"))
        val refused = assertThrows(ApiException::class.java) { runBlocking { api.post<Ok>("/api/admin/refresh") } }
        assertEquals("admin_locked", refused.code)
        assertEquals(3, server.requestCount)
    }

    @Test
    fun `serveur en panne - la copie enregistree est servie`() = runBlocking {
        answer(200, """{"tasks":[{"id":"a","title":"Tâche"}]}""")
        assertFalse(api.read<TasksResponse>("/api/tasks").saved)
        answer(500, "")
        val again = api.read<TasksResponse>("/api/tasks")
        assertTrue(again.saved)
        assertEquals("a", again.value.tasks.single().id)
        // Sans réponse du tout, l'état hors ligne est signalé.
        server.close()
        assertTrue(api.read<TasksResponse>("/api/tasks").saved)
        assertTrue(container.connectivity.state.value.offline)
        val refused = assertThrows(ApiException::class.java) { runBlocking { api.get<Ok>("/api/account") } }
        assertTrue(refused.isOffline)
    }

    @Test
    fun `un refus n est pas remplace par la copie`() = runBlocking {
        answer(200, """{"tasks":[]}""")
        api.get<TasksResponse>("/api/tasks")
        answer(404, error("not_found"))
        val refused = assertThrows(ApiException::class.java) { runBlocking { api.get<TasksResponse>("/api/tasks") } }
        assertEquals("not_found", refused.code)
    }

    @Test
    fun `les cookies de session suivent les requetes et disparaissent a la deconnexion`() = runBlocking {
        answer(200, """{"ok":true}""", "Set-Cookie" to "session=abc; Path=/; HttpOnly; Max-Age=600")
        api.get<Ok>("/api/a")
        answer(200, """{"ok":true}""")
        api.get<Ok>("/api/b")
        server.takeRequest()
        assertEquals("session=abc", server.takeRequest().headers["Cookie"])
        api.setCsrf("a")
        answer(200, """{"ok":true}""")
        container.session.logout()
        server.takeRequest()
        answer(200, """{"ok":true}""")
        api.get<Ok>("/api/c")
        assertNull(server.takeRequest().headers["Cookie"])
    }

    @Test
    fun `cookies repris de l ancienne application`() {
        val header = "__Host-session=s%3D1; autre=x; __Host-csrf=c"
        assertEquals(mapOf("__Host-session" to "s%3D1", "__Host-csrf" to "c"), PanelCookies.parseWebViewCookies(header))
        assertEquals(emptyMap<String, String>(), PanelCookies.parseWebViewCookies(""))
    }

    @Test
    fun `le jeton CSRF repris dure autant que la session`() {
        val origin = "https://panel.test"
        CookieManager.getInstance().setCookie(origin, "__Host-session=s")
        CookieManager.getInstance().setCookie(origin, "__Host-csrf=c")
        val context = ApplicationProvider.getApplicationContext<Application>()
        context.getSharedPreferences("cookies", Context.MODE_PRIVATE).edit().clear().commit()
        val saved = PanelCookies(context, origin).loadForRequest(origin.toHttpUrl())
        assertEquals(setOf("__Host-session", "__Host-csrf"), saved.map { it.name }.toSet())
        val inThirteenDays = System.currentTimeMillis() + 13L * 24 * 3600 * 1000
        assertTrue(saved.all { it.expiresAt > inThirteenDays })
    }

    @Test
    fun `ce qui n est jamais enregistre sur l appareil`() {
        val never = listOf(
            "/api/auth/csrf", "/api/app/release", "/api/gmail/threads/abc", "/api/gmail/messages/a/attachments/1",
            "/api/ecoledirecte/files/PJ/1?name=a", "/api/ai/settings", "/api/revision/availability?examDate=2027-01-01",
            "/api/push", "/api/auth/invitation/x", "/api/admin/users", "/api/admin/logs?limit=50",
            "/api/account/trusted-devices",
        )
        never.forEach { assertFalse(it, OfflinePolicy.isStorable(it)) }
        listOf("/api/tasks", "/api/gmail/threads?label=INBOX", "/api/auth/session", "/api/ecoledirecte/notes")
            .forEach { assertTrue(it, OfflinePolicy.isStorable(it)) }
    }

    @Test
    fun `file d attente - ce qui change pendant l envoi est garde`() {
        val pending = Pending().withHomework(School.PRONOTE, 1, true).withHomework(School.PRONOTE, 2, true)
            .withTask("t", TaskStatus.DONE)
        assertEquals(3, pending.count)
        val changed = pending.withHomework(School.PRONOTE, 2, false)
        val left = changed.withoutHomework(School.PRONOTE, mapOf(1L to true, 2L to true)).withoutTask("t", TaskStatus.DONE)
        assertEquals(mapOf(2L to false), left.homeworkOf(School.PRONOTE))
        assertEquals(1, left.count)
        assertTrue(left.homeworkOf(School.ECOLE_DIRECTE).isEmpty())
    }
}
