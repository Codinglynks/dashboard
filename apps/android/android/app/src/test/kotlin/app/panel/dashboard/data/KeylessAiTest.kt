package app.panel.dashboard.data

import app.panel.dashboard.data.api.ApiException
import app.panel.dashboard.data.api.KeylessAi
import app.panel.dashboard.data.model.AiMessage
import kotlinx.coroutines.async
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** IA sans clé d'OVHcloud, remplacée par un serveur local. */
class KeylessAiTest {
    private val server = MockWebServer()

    /** Client de Panel : il joint le cookie de session à chaque requête. */
    private val http = OkHttpClient.Builder().cookieJar(
        object : CookieJar {
            override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) = Unit

            override fun loadForRequest(url: HttpUrl) =
                listOf(Cookie.Builder().name("session").value("secret").domain(url.host).build())
        },
    ).build()
    private lateinit var ai: KeylessAi

    @Before
    fun start() {
        server.start()
        ai = KeylessAi(http, server.url("/v1/chat/completions").toString())
    }

    @After
    fun stop() = server.close()

    private fun answer(code: Int, body: String) = server.enqueue(MockResponse.Builder().code(code).body(body).build())

    private fun completion(content: String, reason: String = "stop") =
        """{"choices":[{"finish_reason":"$reason","message":{"content":"$content"}}]}"""

    private fun failure() = assertThrows(ApiException::class.java) { runBlocking { ai.ask(emptyList()) } }.code

    @Test
    fun `ni cle, ni cookie, raisonnement coupe`() = runBlocking {
        answer(200, completion("""{\"ok\":true}"""))
        val result = ai.ask(listOf(AiMessage("user", "JSON")))
        assertEquals("true", result.jsonObject.getValue("ok").jsonPrimitive.content)
        val request = server.takeRequest()
        assertNull(request.headers["Cookie"])
        assertNull(request.headers["Authorization"])
        val body = Json.parseToJsonElement(request.body!!.utf8()).jsonObject
        assertEquals("none", body.getValue("reasoning_effort").jsonPrimitive.content)
        assertEquals("Qwen3.8-27B", body.getValue("model").jsonPrimitive.content)
    }

    @Test
    fun `chaque echec a son code`() {
        answer(429, "")
        assertEquals("ai_quota", failure())
        answer(500, "")
        assertEquals("ai_unavailable", failure())
        listOf("", "[]", "{}", """{"choices":[]}""", completion("pas du JSON"), completion("{", "length")).forEach {
            answer(200, it)
            assertEquals(it, "ai_bad_output", failure())
        }
        server.close()
        assertEquals("ai_unavailable", failure())
    }

    @Test
    fun `attend au-dela de deux requetes par minute`() = runTest {
        val ai = KeylessAi(http, now = { currentTime })
        ai.turn()
        ai.turn()
        // Page quittée pendant l'attente : le tour n'est pas pris.
        val left = launch { ai.turn() }
        runCurrent()
        left.cancelAndJoin()
        val third = async { ai.turn() }
        advanceTimeBy(60_000)
        assertFalse(third.isCompleted)
        advanceTimeBy(3_000)
        assertTrue(third.isCompleted)
    }
}
