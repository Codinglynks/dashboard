package app.panel.dashboard.ui

import android.app.Application
import androidx.compose.ui.test.junit4.v2.createComposeRule
import app.panel.dashboard.TestData
import app.panel.dashboard.ui.navigation.PageRequest
import app.panel.dashboard.ui.navigation.PanelApp
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

private const val INBOX = "GET /api/gmail/threads?label=INBOX"
private const val ASK = "POST /v1/chat/completions"
private const val ANSWER = "POST /api/gmail/replies/keyless/answers"

private const val VERDICT = """{"needsReply":true,"minutes":5,"dueDate":""}"""

/** IA sans clé : activée dans les paramètres, puis appelée par l'application elle-même. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = Application::class, qualifiers = "fr-w411dp-h891dp-xhdpi")
class KeylessTest {
    @get:Rule
    val compose = createComposeRule()

    private val panel = FakePanel(STARTUP_DEFAULTS)

    private fun open(page: String) {
        compose.mainClock.autoAdvance = false
        val container = panel.container()
        val request = PageRequest()
        compose.setContent { PanelApp(container, request) }
        compose.settle(panel)
        request.url = page
        compose.settle(panel)
    }

    /** Boîte de réception enregistrée, avec ou sans mail à analyser. */
    private fun inbox(pending: Boolean): String {
        val box = TestData.fixtures.getValue("responses").jsonObject.getValue(INBOX).jsonObject.getValue("body").jsonObject
        val list = JsonObject(
            box.getValue("list").jsonObject + ("analysisPending" to JsonPrimitive(false)) + ("keylessPending" to JsonPrimitive(pending)),
        )
        return JsonObject(box + ("list" to list)).toString()
    }

    private fun analyzing() {
        panel.answer(INBOX, inbox(pending = true))
        panel.answer("POST /api/gmail/replies/keyless", """{"mails":[{"id":"m1","messages":[{"role":"user","content":"JSON"}]},{"id":"m2","messages":[]}]}""")
        panel.answer(ANSWER, inbox(pending = false))
    }

    private fun sent(key: String) = panel.writes.filter { it.first == key }.map { Json.parseToJsonElement(it.second).jsonObject }

    @Test
    fun enabledWithoutKey() {
        panel.answer("GET /api/ai", """{"settings":null}""")
        panel.answer("PUT /api/ai", """{"settings":{"provider":"ovh","model":"Qwen3.8-27B","status":"ok"}}""")
        open("/app/-/settings/connexions")
        compose.tap("Claude (Anthropic)", panel)
        compose.tap("OVHcloud (gratuit)", panel)
        compose.tap("Activer", panel)
        assertEquals("""{"provider":"ovh"}""", sent("PUT /api/ai").single().toString())
        assertTrue(compose.shows("Désactiver et supprimer les analyses"))
    }

    @Test
    fun mailAnalyzedByTheApp() {
        analyzing()
        panel.answer(
            ASK,
            """{"choices":[{"finish_reason":"stop","message":{"content":"{\"needsReply\":true,\"minutes\":5,\"dueDate\":\"\"}"}}]}""",
        )
        open("/app/-/gmail")
        assertEquals(2, sent(ASK).size)
        assertEquals(
            """{"answers":[{"id":"m1","answer":$VERDICT},{"id":"m2","answer":$VERDICT}]}""",
            sent(ANSWER).single().toString(),
        )
    }

    @Test
    fun limitReachedIsReported() {
        analyzing()
        panel.refuse(ASK, 429, "rate_limit")
        open("/app/-/gmail")
        assertEquals("""{"answers":[],"error":"quota"}""", sent(ANSWER).single().toString())
    }
}
