package app.panel.dashboard.ui.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.IconButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import app.panel.dashboard.R
import app.panel.dashboard.data.model.Ok
import app.panel.dashboard.data.model.TrustedDevice
import app.panel.dashboard.data.model.TrustedDevices
import app.panel.dashboard.domain.fmtDateTime
import app.panel.dashboard.ui.auth.Hint
import app.panel.dashboard.ui.auth.LocalDeviceKey
import app.panel.dashboard.ui.auth.TotpDialog
import app.panel.dashboard.ui.components.ConfirmDialog
import app.panel.dashboard.ui.components.ItemGroup
import app.panel.dashboard.ui.components.LoaderContent
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.LocalNotify
import app.panel.dashboard.ui.components.PanelIcon
import app.panel.dashboard.ui.components.PanelListItem
import app.panel.dashboard.ui.components.SecondaryButton
import app.panel.dashboard.ui.components.ShapedIcon
import app.panel.dashboard.ui.components.plannerState
import app.panel.dashboard.ui.components.rememberLoader

/** Appareils de confiance d'un administrateur : liste, ajout avec un code TOTP, retrait. */
@Composable
fun TrustedDevicesPanel() {
    val container = LocalContainer.current
    val key = LocalDeviceKey.current
    val notify = LocalNotify.current
    val loader = rememberLoader("trusted-devices") { container.api.get<TrustedDevices>("/api/account/trusted-devices") }
    val available by produceState<Boolean?>(null, key) { value = key.isAvailable() }
    var adding by remember { mutableStateOf(false) }
    var removing by remember { mutableStateOf<TrustedDevice?>(null) }
    LoaderContent(loader) { (devices) ->
        val here = key.deviceId
        Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(12.dp)) {
            Hint(
                "Un appareil de confiance ouvre le panel Admin avec son empreinte ou son code de déverrouillage, sans code à " +
                    "6 chiffres. Sa clé ne le quitte jamais : elle n’est ni synchronisée, ni enregistrée dans un gestionnaire " +
                    "de mots de passe.",
            )
            if (devices.isNotEmpty()) DeviceList(devices, here) { removing = it }
            if (available == false) {
                Hint(
                    "Cet appareil ne peut pas prouver que la clé reste sur lui, ou son écran n’est pas verrouillé : utilisez " +
                        "votre code.",
                )
            }
            if (available == true && devices.none { it.id == here }) {
                SecondaryButton("Faire confiance à cet appareil", { adding = true }, icon = R.drawable.ic_key)
            }
        }
        removing?.let { device ->
            ConfirmDialog(
                "Retirer « ${device.name} » ?",
                "Le panel Admin n’acceptera plus cet appareil.",
                "Retirer",
                {
                    container.api.delete<Ok>("/api/account/trusted-devices/${device.id}")
                    if (device.id == here) key.forget()
                    container.session.updateUser { it.copy(hasTrustedDevice = devices.size > 1) }
                    loader.reload()
                },
                { removing = null },
            )
        }
    }
    if (adding) {
        TotpDialog(
            text = "Saisissez un code de votre application d’authentification, puis validez avec l’empreinte ou le code de votre " +
                "téléphone. Un code ne sert qu’une fois.",
            onSubmit = { code ->
                val device = key.trust(code)
                adding = false
                notify("« ${device.name} » est maintenant un appareil de confiance.")
                loader.reload()
            },
            onClose = { adding = false },
        )
    }
}

@Composable
private fun DeviceList(devices: List<TrustedDevice>, here: String?, onRemove: (TrustedDevice) -> Unit) {
    val zone = plannerState().zone
    ItemGroup(devices) { device, place ->
        PanelListItem(
            if (device.id == here) "${device.name} (cet appareil)" else device.name,
            place = place,
            text = listOfNotNull(
                "Ajouté le ${fmtDateTime(device.createdAt, zone)}",
                device.lastUsedAt?.let { "Utilisé le ${fmtDateTime(it, zone)}" },
            ).joinToString("\n"),
            leading = { ShapedIcon(R.drawable.ic_key) },
            trailing = { IconButton({ onRemove(device) }) { PanelIcon(R.drawable.ic_delete, "Retirer ${device.name}") } },
        )
    }
}
