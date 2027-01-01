package app.panel.dashboard.data.api

import app.panel.dashboard.data.offline.Connectivity
import app.panel.dashboard.data.offline.OfflinePolicy
import app.panel.dashboard.data.offline.ResponseCache
import app.panel.dashboard.data.offline.SavedResponse
import java.io.File
import java.io.IOException
import java.io.InputStream
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.serializer
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

val PanelJson = Json {
    ignoreUnknownKeys = true
    explicitNulls = false
    coerceInputValues = true
    isLenient = true
    encodeDefaults = true
}

/** Refus de l'API qui changent l'écran affiché, et non une simple erreur. */
enum class AccessRefusal { SIGNED_OUT, PRIVACY, TOTP_SETUP, ADMIN_LOCKED }

/** Donnée lue, et si elle vient de la copie enregistrée sur l'appareil. */
class Read<T>(val value: T, val saved: Boolean)

/**
 * Client de l'API de Panel, équivalent d'`apps/web/src/api.ts` et du service worker du site : cookies de session, jeton
 * CSRF, réseau d'abord puis copie enregistrée.
 */
class PanelApi(
    val origin: String,
    private val http: OkHttpClient,
    private val cache: ResponseCache,
    private val connectivity: Connectivity,
    private val scope: CoroutineScope,
    private val certify: suspend (challenge: String) -> String? = AppAttestation()::certify,
) {
    @Volatile
    private var csrf: String? = null

    /** Redemande le mot de passe quand l'API l'exige ; vrai : la requête est renvoyée. */
    var onPasswordRequired: suspend () -> Boolean = { false }

    /** Demande le code qui ouvre Panel Admin ; vrai : la requête est renvoyée. */
    var onAdminCodeRequired: suspend () -> Boolean = { false }

    private val refusals = MutableSharedFlow<AccessRefusal>(extraBufferCapacity = 8)
    val accessRefusals = refusals.asSharedFlow()

    fun setCsrf(token: String?) {
        csrf = token
    }

    suspend inline fun <reified T> get(path: String): T = read(path, serializer<T>()).value

    suspend inline fun <reified T> read(path: String): Read<T> = read(path, serializer<T>())

    suspend inline fun <reified T> post(path: String, body: JsonElement = JsonObject(emptyMap())): T =
        send("POST", path, body, serializer<T>())

    /** Connexion ou création de compte : l'API n'y accepte que l'application publiée ([AppAttestation]). */
    suspend inline fun <reified T> postAttested(path: String, body: JsonElement): T =
        send("POST", path, body, serializer<T>(), attestation())

    suspend fun attestation(): Map<String, String> {
        val challenge = post<AppChallenge>("/api/auth/app-challenge").challenge ?: return emptyMap()
        // Sans preuve, l'API refuse et donne le message à afficher.
        return certify(challenge)?.let { mapOf(ATTESTATION_HEADER to it) }.orEmpty()
    }

    suspend inline fun <reified T> put(path: String, body: JsonElement): T = send("PUT", path, body, serializer<T>())

    suspend inline fun <reified T> patch(path: String, body: JsonElement): T =
        send("PATCH", path, body, serializer<T>())

    suspend inline fun <reified T> delete(path: String): T = send("DELETE", path, null, serializer<T>())

    suspend fun <T> read(path: String, type: KSerializer<T>): Read<T> {
        if (!OfflinePolicy.isStorable(path)) {
            return Read(decode(type, retryBusy { fetch("GET", path, null) }), saved = false)
        }
        // Le réseau continue en fond après le délai : la copie sera à jour la prochaine fois.
        val request = scope.async {
            runCatching {
                val generation = cache.generation
                retryBusy { fetch("GET", path, null) }.also { cache.write(path, it, generation) }
            }
        }
        val answer = withTimeoutOrNull(OfflinePolicy.TIMEOUT) { request.await() }
        val error = answer?.exceptionOrNull()
        if (error is CancellationException) throw error
        val refused = error != null && !(error is ApiException && OfflinePolicy.shouldFallBack(error.status))
        if (answer != null && error == null) return Read(decode(type, answer.getOrThrow()), saved = false)
        if (error != null && refused) throw error
        val saved = cache.read(path)
        if (saved != null) {
            if (error == null || error.isOffline) connectivity.report(offline = true, savedAt = saved.at)
            return Read(decode(type, saved.body), saved = true)
        }
        return Read(decode(type, request.await().getOrThrow()), saved = false)
    }

    suspend fun saved(path: String): SavedResponse? = cache.read(path)

    suspend fun <T> send(
        method: String,
        path: String,
        body: JsonElement?,
        type: KSerializer<T>,
        headers: Map<String, String> = emptyMap(),
    ): T {
        val text = body?.toString()
        try {
            return decode(type, sendWithCsrf(method, path, text, headers))
        } catch (error: ApiException) {
            val confirmed = when (error.code) {
                "password_confirmation_required" -> onPasswordRequired()
                "admin_locked" -> onAdminCodeRequired()
                else -> false
            }
            if (!confirmed) throw error
            return decode(type, sendWithCsrf(method, path, text, headers))
        }
    }

    /** Jeton CSRF périmé : un seul nouvel essai. */
    private suspend fun sendWithCsrf(method: String, path: String, body: String?, headers: Map<String, String>): String = try {
        fetch(method, path, body, headers)
    } catch (error: ApiException) {
        if (error.status != 403 || error.code != "csrf") throw error
        csrf = null
        fetch(method, path, body, headers)
    }

    private suspend fun loadCsrf(): String = csrf ?: decode(
        CsrfToken.serializer(),
        fetch("GET", "/api/auth/csrf", null),
    ).csrfToken.also { csrf = it }

    /** Lectures refusées faute de place (503 avec `Retry-After`, ex. Pronote occupé) : quelques nouveaux essais. */
    private suspend fun retryBusy(run: suspend () -> String): String {
        repeat(BUSY_RETRIES) {
            try {
                return run()
            } catch (error: BusyException) {
                delay(error.seconds.coerceAtMost(10).seconds)
            }
        }
        return try {
            run()
        } catch (error: BusyException) {
            throw error.error
        }
    }

    private suspend fun fetch(method: String, path: String, body: String?, headers: Map<String, String> = emptyMap()): String {
        val request = request(path)
            .method(method, body?.toRequestBody(JSON) ?: if (method in WITH_BODY) "".toRequestBody() else null)
            .header("Accept", "application/json")
        headers.forEach { (name, value) -> request.header(name, value) }
        if (method != "GET") request.header("X-CSRF-Token", loadCsrf())
        val (status, text, retryAfter) = execute(request.build(), method).use { response ->
            Triple(response.code, readText(response, method), response.header("Retry-After")?.toLongOrNull())
        }
        connectivity.report(offline = false)
        if (status in 200..299) return text
        val error = parseError(status, text)
        reportRefusal(error, path)
        if (method == "GET" && status == 503 && retryAfter != null && retryAfter > 0) {
            throw BusyException(error, retryAfter)
        }
        throw error
    }

    private fun reportRefusal(error: ApiException, path: String) {
        val refusal = when {
            // Une connexion refusée répond aussi 401 : il n'y a alors pas de session à fermer.
            error.status == 401 && !path.startsWith("/api/auth/") && error.code == "unauthorized" ->
                AccessRefusal.SIGNED_OUT
            error.status == 403 && error.code == "privacy_not_accepted" -> AccessRefusal.PRIVACY
            error.status == 403 && error.code == "totp_setup_required" -> AccessRefusal.TOTP_SETUP
            error.status == 403 && error.code == "admin_locked" -> AccessRefusal.ADMIN_LOCKED
            else -> return
        }
        refusals.tryEmit(refusal)
    }

    private fun request(path: String) = Request.Builder().url(origin + path).header(PRIVACY_HEADER, "1")

    private suspend fun execute(request: Request, method: String): Response = try {
        http.newCall(request).await()
    } catch (error: IOException) {
        throw offline(method, error)
    }

    private suspend fun readText(response: Response, method: String): String = withContext(Dispatchers.IO) {
        try {
            response.body.string()
        } catch (error: IOException) {
            throw offline(method, error)
        }
    }

    private fun offline(method: String, cause: IOException): ApiException {
        connectivity.report(offline = true)
        val message = when {
            connectivity.hasNetwork() -> "Impossible de joindre le serveur"
            method == "GET" -> "Vous êtes hors ligne et ces données n’ont pas encore été enregistrées sur cet appareil."
            else -> "Vous êtes hors ligne : réessayez une fois la connexion rétablie."
        }
        return ApiException(0, ApiException.NETWORK, message).apply { initCause(cause) }
    }

    /** Fichier (pièce jointe, document) : jamais enregistré hors du dossier demandé. */
    suspend fun download(path: String, target: File): String = withContext(Dispatchers.IO) {
        open(path) { type, stream ->
            target.outputStream().use { stream.copyTo(it) }
            type
        }
    }

    suspend fun bytes(path: String): ByteArray = withContext(Dispatchers.IO) { open(path) { _, stream -> stream.readBytes() } }

    /** Image d'un mail, lue par sa vue verrouillée (fil d'exécution de la WebView). */
    fun openBlocking(path: String): Response = http.newCall(request(path).build()).execute()

    private suspend fun <T> open(path: String, use: (type: String, body: InputStream) -> T): T =
        execute(request(path).build(), "GET").use { response ->
            if (!response.isSuccessful) throw parseError(response.code, response.body.string())
            try {
                use(response.header("Content-Type").orEmpty(), response.body.byteStream())
            } catch (error: IOException) {
                throw offline("GET", error)
            }
        }

    private suspend fun <T> decode(type: KSerializer<T>, text: String): T = withContext(Dispatchers.Default) {
        try {
            PanelJson.decodeFromString(type, text)
        } catch (error: SerializationException) {
            throw ApiException(200, "invalid_response", "Réponse inattendue du serveur").apply { initCause(error) }
        }
    }

    private companion object {
        const val PRIVACY_HEADER = "X-Panel-Privacy-Consent"
        const val ATTESTATION_HEADER = "X-Panel-Attestation"
        const val BUSY_RETRIES = 3
        val JSON = "application/json; charset=utf-8".toMediaType()
        val WITH_BODY = setOf("POST", "PUT", "PATCH")
    }
}

@kotlinx.serialization.Serializable
private class CsrfToken(val csrfToken: String)

@kotlinx.serialization.Serializable
private class AppChallenge(val challenge: String? = null)

private class BusyException(val error: ApiException, val seconds: Long) : Exception(error)

fun parseError(status: Int, text: String): ApiException {
    val error = try {
        (PanelJson.parseToJsonElement(text) as? JsonObject)?.get("error") as? JsonObject
    } catch (_: SerializationException) {
        null
    }
    fun JsonObject.string(key: String) = get(key)?.takeIf { it !is JsonNull }?.jsonPrimitive?.contentOrNull
    return ApiException(
        status,
        error?.string("code") ?: "http_$status",
        error?.string("message") ?: "Une erreur est survenue",
        (error?.get("issues") as? JsonArray)?.mapNotNull { it.jsonObject.string("message") }.orEmpty(),
    )
}

private suspend fun Call.await(): Response = suspendCancellableCoroutine { continuation ->
    continuation.invokeOnCancellation { cancel() }
    enqueue(
        object : Callback {
            override fun onFailure(call: Call, e: IOException) = continuation.resumeWithException(e)

            override fun onResponse(call: Call, response: Response) =
                continuation.resume(response) { _, unused, _ -> unused.close() }
        },
    )
}
