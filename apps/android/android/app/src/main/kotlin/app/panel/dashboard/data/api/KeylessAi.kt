package app.panel.dashboard.data.api

import app.panel.dashboard.data.model.AiMessage
import app.panel.dashboard.domain.KEYLESS_MODEL
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.time.Duration.Companion.nanoseconds
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject
import okhttp3.CookieJar
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

/**
 * IA gratuite et sans clé d'OVHcloud, appelée directement par le téléphone, comme par le navigateur sur le site
 * (`apps/web/src/panel/ai/keyless.ts`) : l'accès est limité par adresse IP. Aucun cookie de Panel n'est transmis.
 */
class KeylessAi(
    http: OkHttpClient,
    private val url: String = "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions",
    private val now: () -> Long = { System.nanoTime().nanoseconds.inWholeMilliseconds },
) {
    private val http = http.newBuilder().cookieJar(CookieJar.NO_COOKIES).callTimeout(30, TimeUnit.SECONDS).build()
    private val turns = ArrayDeque<Long>()

    /** Attend que la limite de deux requêtes par minute permette la suivante. À appeler depuis le fil principal. */
    suspend fun turn() {
        while (true) {
            while (turns.isNotEmpty() && turns.first() <= now() - MINUTE) turns.removeFirst()
            if (turns.size < PER_MINUTE) break
            delay(turns.first() + MINUTE - now())
        }
        turns.addLast(now())
    }

    /** Réponse JSON de l'IA, à vérifier par l'appelant. Attendre d'abord son [turn]. */
    suspend fun ask(messages: List<AiMessage>): JsonElement = withContext(Dispatchers.IO) {
        val body = buildJsonObject {
            put("model", KEYLESS_MODEL)
            putJsonArray("messages") {
                messages.forEach {
                    addJsonObject {
                        put("role", it.role)
                        put("content", it.content)
                    }
                }
            }
            // Le raisonnement épuiserait à lui seul les 500 jetons accordés sans clé.
            put("reasoning_effort", "none")
            putJsonObject("response_format") { put("type", "json_object") }
        }
        val request = Request.Builder().url(url).post(body.toString().toRequestBody("application/json".toMediaType())).build()
        val text = try {
            http.newCall(request).execute().use { response ->
                if (response.code == 429) throw failure(QUOTA, "La limite de l’IA gratuite est atteinte. Réessayez dans une minute.")
                if (!response.isSuccessful) throw unavailable()
                response.body.string()
            }
        } catch (error: IOException) {
            throw unavailable().apply { initCause(error) }
        }
        parse(text) ?: throw badOutput()
    }

    private fun parse(text: String): JsonElement? = try {
        val choice = PanelJson.parseToJsonElement(text).jsonObject["choices"]?.jsonArray?.firstOrNull()?.jsonObject
        val content = choice?.get("message")?.jsonObject?.get("content") as? JsonPrimitive
        if ((choice?.get("finish_reason") as? JsonPrimitive)?.contentOrNull == "stop") {
            content?.contentOrNull?.let { Json.parseToJsonElement(it) }
        } else {
            null
        }
    } catch (_: SerializationException) {
        null
    } catch (_: IllegalArgumentException) {
        null
    }

    companion object {
        const val QUOTA = "ai_quota"
        const val BAD_OUTPUT = "ai_bad_output"
        private const val PER_MINUTE = 2
        private const val MINUTE = 62_000L

        private fun failure(code: String, message: String) = ApiException(502, code, message)

        private fun unavailable() = failure("ai_unavailable", "OVHcloud ne répond pas. Réessayez plus tard.")

        fun badOutput() = failure(BAD_OUTPUT, "L’IA n’a pas donné de réponse utilisable.")
    }
}
