package app.panel.dashboard.ui

import androidx.test.core.app.ApplicationProvider
import app.panel.dashboard.AppContainer
import app.panel.dashboard.TestData
import app.panel.dashboard.domain.PanelClock
import java.net.UnknownHostException
import java.time.Instant
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer

/** Serveur de Panel remplacé par les réponses enregistrées de l'API factice. */
class FakePanel(changes: Map<String, String> = emptyMap()) : Interceptor {
    private val changes = ConcurrentHashMap(changes.mapValues { Json.parseToJsonElement(it.value) })
    private val recorded = TestData.fixtures.getValue("responses").jsonObject
    private val refusals = ConcurrentHashMap<String, Pair<Int, String>>()
    val running = AtomicInteger()

    @Volatile
    var offline = false

    /** Durée de chaque réponse, en millisecondes : laisse l'écran changer pendant une requête. */
    @Volatile
    var latency = 0L
    val missing = mutableSetOf<String>()

    /** Écritures reçues, avec leur contenu. */
    val writes = CopyOnWriteArrayList<Pair<String, String>>()

    /** Requêtes gardées sans réponse jusqu'à [release] : l'écran reste en chargement. */
    @Volatile
    var held: Regex? = null
    private val gate = CountDownLatch(1)

    fun release() = gate.countDown()

    init {
        val now = Instant.parse(TestData.fixtures.getValue("recordedAt").jsonPrimitive.content)
        PanelClock.source = { now }
    }

    fun answer(request: String, json: String) {
        changes[request] = Json.parseToJsonElement(json)
    }

    /** Refuse la prochaine requête [request], une seule fois. */
    fun refuse(request: String, status: Int, code: String) {
        refusals[request] = status to code
    }

    fun container() = AppContainer(ApplicationProvider.getApplicationContext(), ORIGIN, this)

    override fun intercept(chain: Interceptor.Chain): Response {
        if (held?.containsMatchIn(chain.request().url.encodedPath) == true) gate.await()
        running.incrementAndGet()
        try {
            if (offline) throw UnknownHostException("hors ligne")
            Thread.sleep(latency)
            val url = chain.request().url
            val path = url.encodedPath + url.encodedQuery?.let { "?$it" }.orEmpty()
            val key = "${chain.request().method} $path"
            chain.request().body?.let { writes += key to Buffer().also(it::writeTo).readUtf8() }
            refusals.remove(key)?.let { (status, code) ->
                return Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(status).message("Refus")
                    .body("""{"error":{"code":"$code","message":"Refusé"}}""".toResponseBody("application/json".toMediaType()))
                    .build()
            }
            val answer = recorded[key]?.jsonObject ?: closest(key)
            val body = changes[key] ?: changes["${chain.request().method} ${url.encodedPath}"] ?: answer?.get("body")
                // Une écriture sans réponse enregistrée est simplement acceptée.
                ?: JsonObject(mapOf("ok" to JsonPrimitive(true))).takeIf { chain.request().method != "GET" }
            if (body == null) missing += key
            val status = if (body == null) 404 else if (changes.containsKey(key)) 200 else answer?.get("status")?.jsonPrimitive?.int ?: 200
            return Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(status).message("OK")
                .body((body ?: JsonObject(emptyMap())).toString().toResponseBody("application/json".toMediaType()))
                .build()
        } finally {
            running.decrementAndGet()
        }
    }

    /** Requête dont les paramètres dépendent de l'heure : la même adresse, sans eux. */
    private fun closest(key: String): JsonObject? {
        val path = key.substringBefore('?')
        return recorded.entries.firstOrNull { it.key.substringBefore('?') == path }?.value?.jsonObject
    }

    companion object {
        const val ORIGIN = "https://panel.test"
    }
}
