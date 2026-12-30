package app.panel.dashboard.ui.auth

import android.app.Activity
import android.app.PendingIntent
import android.os.Build
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.ActivityResult
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts.StartIntentSenderForResult
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import app.panel.dashboard.AppContainer
import app.panel.dashboard.data.api.ApiException
import app.panel.dashboard.data.model.DeviceCreationOptions
import app.panel.dashboard.data.model.DeviceKeyId
import app.panel.dashboard.data.model.DeviceRequestOptions
import app.panel.dashboard.data.model.DeviceUnlock
import app.panel.dashboard.data.model.Ok
import app.panel.dashboard.data.model.TrustedDevice
import app.panel.dashboard.data.model.TrustedDeviceCreated
import com.google.android.gms.fido.Fido
import com.google.android.gms.fido.fido2.api.common.Attachment
import com.google.android.gms.fido.fido2.api.common.AttestationConveyancePreference
import com.google.android.gms.fido.fido2.api.common.AuthenticatorAssertionResponse
import com.google.android.gms.fido.fido2.api.common.AuthenticatorAttestationResponse
import com.google.android.gms.fido.fido2.api.common.AuthenticatorErrorResponse
import com.google.android.gms.fido.fido2.api.common.AuthenticatorSelectionCriteria
import com.google.android.gms.fido.fido2.api.common.ErrorCode
import com.google.android.gms.fido.fido2.api.common.PublicKeyCredential
import com.google.android.gms.fido.fido2.api.common.PublicKeyCredentialCreationOptions
import com.google.android.gms.fido.fido2.api.common.PublicKeyCredentialDescriptor
import com.google.android.gms.fido.fido2.api.common.PublicKeyCredentialParameters
import com.google.android.gms.fido.fido2.api.common.PublicKeyCredentialRequestOptions
import com.google.android.gms.fido.fido2.api.common.PublicKeyCredentialRpEntity
import com.google.android.gms.fido.fido2.api.common.PublicKeyCredentialType
import com.google.android.gms.fido.fido2.api.common.PublicKeyCredentialUserEntity
import com.google.android.gms.fido.fido2.api.common.ResidentKeyRequirement
import com.google.android.gms.tasks.Task
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject

val LocalDeviceKey = staticCompositionLocalOf<DeviceKey> { error("DeviceKey absent") }

/**
 * Appareil de confiance : clé gardée dans la puce du téléphone, qui ouvre Panel Admin avec l'empreinte ou le code de l'écran de
 * verrouillage. Les services Google Play la créent et s'en servent (API FIDO2, la même clé que sur le site) ; l'API de Panel
 * choisit les options et vérifie tout. Appelé depuis le fil principal.
 */
class DeviceKey(private val container: AppContainer) {
    private val fido by lazy { Fido.getFido2ApiClient(container.context) }
    private var launcher: ActivityResultLauncher<IntentSenderRequest>? = null

    /** Fenêtre d'Android affichée, jusqu'à sa réponse. */
    private var window: CompletableDeferred<ActivityResult?>? = null
    private var unlocking: Deferred<Unit>? = null
    private var locking: Job? = null

    /** Panel Admin est à l'écran. */
    private var visible = false

    /** La prochaine fois que Panel Admin s'affiche, l'empreinte est demandée d'office. */
    private var askOnShow = true

    /** Cet appareil dans la liste du compte ; `null` : il n'y est pas. */
    val deviceId get() = container.session.user?.let { user -> container.preferences.trustedDevice(user.id).takeIf { user.hasTrustedDevice } }

    fun attach(next: ActivityResultLauncher<IntentSenderRequest>) {
        launcher = next
    }

    fun detach() {
        launcher = null
        onResult(null)
    }

    fun onResult(result: ActivityResult?) {
        window?.complete(result)
        window = null
    }

    /** Services Google Play présents et écran verrouillé ; l'API refuse ensuite un appareil qui ne prouve pas où est la clé. */
    suspend fun isAvailable() = try {
        fido.isUserVerifyingPlatformAuthenticatorAvailable().await() == true
    } catch (_: ApiException) {
        false
    }

    /** Ajoute cet appareil ; [code] est un code TOTP. */
    suspend fun trust(code: String): TrustedDevice {
        val user = container.session.user ?: throw cancelled()
        val options: DeviceCreationOptions = container.api.post("$PATH/options", buildJsonObject { put("code", code) })
        val key = ask(fido.getRegisterPendingIntent(options.toFido()))
        val response = key.response as? AuthenticatorAttestationResponse ?: throw unusable()
        val created: TrustedDeviceCreated = container.api.post(
            PATH,
            buildJsonObject {
                put("name", Build.MODEL.trim().take(NAME_LENGTH).ifEmpty { "Appareil Android" })
                put(
                    "credential",
                    key.toBody(
                        "clientDataJSON" to response.clientDataJSON,
                        "attestationObject" to response.attestationObject,
                    ),
                )
            },
        )
        container.preferences.setTrustedDevice(user.id, created.device.id)
        container.session.updateUser { it.copy(hasTrustedDevice = true) }
        return created.device
    }

    fun forget() {
        container.session.user?.let { container.preferences.setTrustedDevice(it.id, null) }
    }

    /**
     * Ouvre Panel Admin. Sans [deviceId], le téléphone cherche lui-même sa clé parmi celles du compte. Une demande déjà en cours
     * est reprise : Android n'en affiche qu'une à la fois.
     */
    suspend fun unlock(deviceId: String? = null) {
        val current = unlocking?.takeIf { it.isActive }
            ?: container.scope.async { requestUnlock(deviceId) }.also { unlocking = it }
        current.await()
    }

    /** Vrai si cet appareil a ouvert Panel Admin ; sinon, le code prend le relais. */
    suspend fun tryUnlock(): Boolean {
        val id = deviceId ?: return false
        return try {
            unlock(id)
            true
        } catch (_: ApiException) {
            false
        }
    }

    private suspend fun requestUnlock(deviceId: String?) {
        locking?.join()
        val user = container.session.user ?: throw cancelled()
        val unlocked = try {
            val options: DeviceRequestOptions =
                container.api.post("$UNLOCK_PATH/options", buildJsonObject { if (deviceId != null) put("deviceId", deviceId) })
            val key = ask(fido.getSignPendingIntent(options.toFido()))
            val response = key.response as? AuthenticatorAssertionResponse ?: throw unusable()
            container.api.post<DeviceUnlock>(
                UNLOCK_PATH,
                buildJsonObject {
                    put(
                        "credential",
                        key.toBody(
                            "clientDataJSON" to response.clientDataJSON,
                            "authenticatorData" to response.authenticatorData,
                            "signature" to response.signature,
                        ),
                    )
                },
            )
        } catch (error: ApiException) {
            // Retiré depuis un autre appareil : il n'est plus proposé d'office.
            if (error.code == "device_not_trusted") container.preferences.setTrustedDevice(user.id, null)
            throw error
        }
        container.preferences.setTrustedDevice(user.id, unlocked.deviceId)
        container.session.updateUser { it.copy(adminUnlockSeconds = unlocked.adminUnlockSeconds, adminUnlockedByDevice = true) }
        // Panel Admin quitté pendant la demande : rien ne doit rester ouvert.
        if (!visible) lock()
    }

    /** Panel Admin s'affiche : l'empreinte ou le code de l'appareil est demandé aussitôt. */
    fun onShow() {
        if (visible) return
        visible = true
        val user = container.session.user ?: return
        // Reste d'une ouverture précédente (application fermée brutalement) : à refermer d'abord.
        if (user.adminUnlockedByDevice) lock()
        if (!askOnShow || container.session.user?.adminUnlocked == true) return
        askOnShow = false
        container.scope.launch { tryUnlock() }
    }

    /** Application en arrière-plan : ce que l'appareil avait ouvert se referme, et sera redemandé au retour. */
    fun onHide() {
        // La fenêtre de l'empreinte passe elle-même devant l'application.
        if (window != null) return
        visible = false
        if (container.session.user?.adminUnlockedByDevice != true) return
        lock()
        askOnShow = true
    }

    /** Panel Admin est quitté. */
    fun onLeave() {
        visible = false
        askOnShow = true
        if (container.session.user?.adminUnlockedByDevice == true) lock()
    }

    private fun lock() {
        container.session.updateUser { it.copy(adminUnlockSeconds = 0, adminUnlockedByDevice = false) }
        locking = container.scope.launch {
            try {
                container.api.post<Ok>("/api/admin/lock")
            } catch (_: ApiException) {
                // Sans réseau, l'API referme d'elle-même à la fin du délai.
            }
        }
    }

    private suspend fun ask(request: Task<PendingIntent>): PublicKeyCredential {
        val intent = request.await()
        val launcher = launcher ?: throw cancelled()
        val answer = CompletableDeferred<ActivityResult?>().also { window = it }
        launcher.launch(IntentSenderRequest.Builder(intent).build())
        val result = answer.await()?.takeIf { it.resultCode == Activity.RESULT_OK } ?: throw cancelled()
        val bytes = result.data?.getByteArrayExtra(Fido.FIDO2_KEY_CREDENTIAL_EXTRA) ?: throw unusable()
        val key = PublicKeyCredential.deserializeFromBytes(bytes)
        (key.response as? AuthenticatorErrorResponse)?.let { throw refused(it) }
        return key
    }

    private companion object {
        const val PATH = "/api/account/trusted-devices"
        const val UNLOCK_PATH = "/api/admin/unlock/device"
        const val NAME_LENGTH = 60
    }
}

/** Clé de cet appareil, reliée à la fenêtre qui affichera la demande d'Android. */
@Composable
fun rememberDeviceKey(container: AppContainer): DeviceKey {
    val key = remember(container) { DeviceKey(container) }
    val launcher = rememberLauncherForActivityResult(StartIntentSenderForResult()) { key.onResult(it) }
    DisposableEffect(key, launcher) {
        key.attach(launcher)
        onDispose { key.detach() }
    }
    return key
}

private fun cancelled() = ApiException(0, "device_cancelled", "Demande annulée ou expirée.")

/** [reason] : ce qu'Android a répondu, affiché pour savoir quoi corriger. */
private fun unusable(reason: String? = null) =
    ApiException(0, "device", "Cet appareil ne permet pas d’utiliser une clé de confiance.${detail(reason)}")

private fun detail(reason: String?) = if (reason.isNullOrBlank()) "" else " Réponse d’Android : $reason"

private fun refused(error: AuthenticatorErrorResponse) = when (error.errorCode) {
    ErrorCode.NOT_ALLOWED_ERR, ErrorCode.ABORT_ERR, ErrorCode.TIMEOUT_ERR -> cancelled()
    ErrorCode.INVALID_STATE_ERR -> ApiException(0, "device_known", "Cet appareil est déjà un appareil de confiance.")
    // Android n'a pas pu vérifier que l'application appartient à Panel (assetlinks.json, docs/android.md).
    ErrorCode.SECURITY_ERR ->
        ApiException(
            0,
            "device_app",
            "Cette version de l’application n’est pas autorisée à utiliser une clé de confiance.${detail(error.reason)}",
        )
    else -> unusable(error.reason)
}

private val AuthenticatorErrorResponse.reason get() = listOfNotNull(errorCode.name, errorMessage).joinToString(", ")

private suspend fun <T> Task<T>.await(): T = suspendCancellableCoroutine { waiting ->
    addOnSuccessListener { waiting.resume(it) }
    addOnCanceledListener { waiting.resumeWithException(cancelled()) }
    addOnFailureListener { waiting.resumeWithException(unusable(it.message).apply { initCause(it) }) }
}

/**
 * « Clé non détectable » exigée : c'est elle qu'Android garde sur l'appareil et accompagne d'une preuve. Une clé détectable
 * irait dans le gestionnaire de mots de passe.
 */
private fun DeviceCreationOptions.toFido() = PublicKeyCredentialCreationOptions.Builder()
    .setRp(PublicKeyCredentialRpEntity(rp.id, rp.name, null))
    .setUser(PublicKeyCredentialUserEntity(bytes(user.id), user.name, null, user.displayName))
    .setChallenge(bytes(challenge))
    .setParameters(pubKeyCredParams.map { PublicKeyCredentialParameters(it.type, it.alg) })
    .setTimeoutSeconds(timeout / 1000.0)
    .setExcludeList(excludeCredentials.map { it.toFido() })
    .setAuthenticatorSelection(
        AuthenticatorSelectionCriteria.Builder()
            .setAttachment(Attachment.PLATFORM)
            .setRequireResidentKey(false)
            .setResidentKeyRequirement(ResidentKeyRequirement.RESIDENT_KEY_DISCOURAGED)
            .build(),
    )
    .setAttestationConveyancePreference(AttestationConveyancePreference.DIRECT)
    .setAttestationFormats(attestationFormats)
    .build()

private fun DeviceRequestOptions.toFido() = PublicKeyCredentialRequestOptions.Builder()
    .setRpId(rpId)
    .setChallenge(bytes(challenge))
    .setTimeoutSeconds(timeout / 1000.0)
    .setAllowList(allowCredentials.map { it.toFido() })
    .build()

private fun DeviceKeyId.toFido() = PublicKeyCredentialDescriptor(PublicKeyCredentialType.PUBLIC_KEY.toString(), bytes(id), null)

private fun PublicKeyCredential.toBody(vararg fields: Pair<String, ByteArray>): JsonObject {
    val id = text(rawId ?: throw unusable())
    return buildJsonObject {
        put("id", id)
        put("rawId", id)
        put("type", "public-key")
        putJsonObject("response") { fields.forEach { (name, value) -> put(name, text(value)) } }
    }
}

private const val BASE64URL = Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP

private fun bytes(base64url: String): ByteArray = Base64.decode(base64url, BASE64URL)

private fun text(bytes: ByteArray): String = Base64.encodeToString(bytes, BASE64URL)
