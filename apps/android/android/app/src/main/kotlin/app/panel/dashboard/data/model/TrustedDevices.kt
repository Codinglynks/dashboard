package app.panel.dashboard.data.model

import kotlinx.serialization.Serializable

/* Schémas de packages/shared/src/trusted-devices.ts ; les octets y sont en base64url. */

@Serializable
data class TrustedDevice(val id: String, val name: String, val createdAt: String, val lastUsedAt: String? = null)

@Serializable
data class TrustedDevices(val devices: List<TrustedDevice> = emptyList())

@Serializable
class TrustedDeviceCreated(val device: TrustedDevice)

@Serializable
class DeviceKeyId(val id: String)

@Serializable
class DeviceCreationOptions(
    val rp: RelyingParty,
    val user: KeyOwner,
    val challenge: String,
    val pubKeyCredParams: List<Parameters>,
    val timeout: Long,
    val excludeCredentials: List<DeviceKeyId> = emptyList(),
    val attestationFormats: List<String> = emptyList(),
) {
    @Serializable
    class RelyingParty(val id: String, val name: String)

    @Serializable
    class KeyOwner(val id: String, val name: String, val displayName: String)

    @Serializable
    class Parameters(val type: String, val alg: Int)
}

@Serializable
class DeviceRequestOptions(
    val rpId: String,
    val challenge: String,
    val timeout: Long,
    val allowCredentials: List<DeviceKeyId> = emptyList(),
)

@Serializable
class DeviceUnlock(val adminUnlockSeconds: Long = 0, val deviceId: String)
