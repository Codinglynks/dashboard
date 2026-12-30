package app.panel.dashboard.ui.settings

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import android.net.Uri
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.IconButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.graphics.createBitmap
import androidx.exifinterface.media.ExifInterface
import app.panel.dashboard.R
import app.panel.dashboard.data.api.ApiException
import app.panel.dashboard.data.model.AccountInfo
import app.panel.dashboard.data.model.AvatarResult
import app.panel.dashboard.data.model.Identity
import app.panel.dashboard.data.model.Ok
import app.panel.dashboard.ui.auth.PasswordForm
import app.panel.dashboard.ui.auth.TotpPanel
import app.panel.dashboard.ui.components.ConfirmDialog
import app.panel.dashboard.ui.components.FormError
import app.panel.dashboard.ui.components.ItemGroup
import app.panel.dashboard.ui.components.LoaderContent
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.LocalNotify
import app.panel.dashboard.ui.components.LocalUser
import app.panel.dashboard.ui.components.PanelField
import app.panel.dashboard.ui.components.PanelIcon
import app.panel.dashboard.ui.components.PanelListItem
import app.panel.dashboard.ui.components.SecondaryButton
import app.panel.dashboard.ui.components.SectionTitle
import app.panel.dashboard.ui.components.ShapedIcon
import app.panel.dashboard.ui.components.SubmitButton
import app.panel.dashboard.ui.components.openWeb
import app.panel.dashboard.ui.components.privacyUrl
import app.panel.dashboard.ui.components.rememberAction
import app.panel.dashboard.ui.components.rememberLoader
import app.panel.dashboard.ui.more.Avatar
import java.io.ByteArrayOutputStream
import java.io.IOException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

private const val NAME_LENGTH = 60

@Composable
fun AccountSection() {
    val container = LocalContainer.current
    val user = LocalUser.current
    val context = LocalContext.current
    val account = rememberLoader("account") { container.api.get<AccountInfo>("/api/account") }
    Profile()
    LoaderContent(account) { info ->
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            SectionTitle("Méthodes de connexion")
            Identities(info.identities, account::reload)
            SectionTitle(if (info.hasPassword) "Changer le mot de passe" else "Créer un mot de passe")
            PasswordForm(info, account::reload)
            SectionTitle("Double authentification")
            TotpPanel(info, user.isAdmin, account::reload)
            if (user.isAdmin && info.totpEnabled) {
                SectionTitle("Appareils de confiance")
                TrustedDevicesPanel()
            }
            SectionTitle("Appareils connectés")
            OtherSessions()
        }
    }
    PanelListItem(
        "Politique de confidentialité",
        text = "Ce que Panel fait de vos données",
        leading = { ShapedIcon(R.drawable.ic_policy) },
        trailing = { PanelIcon(R.drawable.ic_open_in_new) },
        onClick = { context.openWeb(privacyUrl(container)) },
    )
}

@Composable
private fun Profile() {
    val container = LocalContainer.current
    val user = LocalUser.current
    val context = LocalContext.current
    val notify = LocalNotify.current
    val photo = rememberAction()
    val rename = rememberAction()
    var name by rememberSaveable(user.displayName) { mutableStateOf(user.displayName) }
    val picker = rememberLauncherForActivityResult(PickVisualMedia()) { uri ->
        if (uri != null) {
            photo.run {
                val data = withContext(Dispatchers.IO) { squarePhoto(context, uri) }
                val result = container.api.put<AvatarResult>("/api/account/avatar", buildJsonObject { put("dataUrl", data) })
                container.session.updateUser { it.copy(avatarVersion = result.avatarVersion) }
            }
        }
    }
    Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(16.dp), Alignment.CenterVertically) {
        Avatar(size = 96.dp)
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            SecondaryButton(
                if (user.avatarVersion == null) "Ajouter une photo" else "Changer la photo",
                { picker.launch(PickVisualMediaRequest(PickVisualMedia.ImageOnly)) },
                icon = R.drawable.ic_photo_camera,
                enabled = !photo.busy,
            )
            if (user.avatarVersion != null) {
                SecondaryButton(
                    "Retirer",
                    {
                        photo.run {
                            container.api.delete<Ok>("/api/account/avatar")
                            container.session.updateUser { it.copy(avatarVersion = null) }
                        }
                    },
                    icon = R.drawable.ic_delete,
                    enabled = !photo.busy,
                )
            }
        }
    }
    FormError(photo.error)
    PanelField("Nom affiché", name, { name = it.take(NAME_LENGTH) }, icon = R.drawable.ic_person)
    FormError(rename.error)
    if (name.trim() != user.displayName) {
        SubmitButton(
            "Enregistrer le nom",
            {
                rename.run {
                    val next = name.trim()
                    container.api.patch<Ok>("/api/account/profile", buildJsonObject { put("displayName", next) })
                    container.session.updateUser { it.copy(displayName = next) }
                    notify("Nom enregistré.")
                }
            },
            Modifier.fillMaxWidth(),
            rename.busy,
            name.isNotBlank(),
        )
    }
}

@Composable
private fun Identities(identities: List<Identity>, onChange: () -> Unit) {
    val container = LocalContainer.current
    val user = LocalUser.current
    var removing by remember { mutableStateOf<Identity?>(null) }
    ItemGroup(identities) { identity, place ->
        val (label, icon) = when (identity.provider) {
            "password" -> "Identifiant et mot de passe" to R.drawable.ic_key
            "google" -> "Google" to R.drawable.ic_mail
            "ecoledirecte" -> "École Directe" to R.drawable.ic_school
            else -> identity.provider to R.drawable.ic_account_circle
        }
        PanelListItem(
            label,
            place = place,
            text = identity.label,
            leading = { ShapedIcon(icon) },
            // La dernière méthode reste : sans elle, plus aucune connexion possible.
            trailing = if (identities.size > 1) {
                { IconButton({ removing = identity }) { PanelIcon(R.drawable.ic_delete, "Retirer $label") } }
            } else {
                null
            },
        )
    }
    removing?.let { identity ->
        ConfirmDialog(
            "Retirer cette méthode ?",
            "Vous ne pourrez plus vous connecter à Panel de cette façon.",
            "Retirer",
            {
                container.api.delete<Ok>("/api/account/identities/${identity.id}")
                onChange()
                // École Directe ou Google retiré : ses pages disparaissent aussi.
                if (identity.provider != "password") container.integrations.load(user.id)
            },
            { removing = null },
        )
    }
}

@Composable
private fun OtherSessions() {
    val container = LocalContainer.current
    val notify = LocalNotify.current
    var asking by remember { mutableStateOf(false) }
    SecondaryButton("Déconnecter mes autres appareils", { asking = true }, icon = R.drawable.ic_logout)
    if (asking) {
        ConfirmDialog(
            "Déconnecter vos autres appareils ?",
            "Vous resterez connecté ici.",
            "Déconnecter",
            {
                container.api.post<Ok>("/api/account/sessions/revoke-others")
                notify("Les autres sessions ont été fermées.")
            },
            { asking = false },
            icon = R.drawable.ic_logout,
        )
    }
}

// --- Photo de profil ---

private const val SIDE = 256
private const val MAX_BYTES = 10 * 1024 * 1024

/** Carré de 256 px recadré au centre, en JPEG : la photo d'origine et sa position ne quittent pas l'appareil. */
private fun squarePhoto(context: Context, uri: Uri): String {
    val bytes = try {
        context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
    } catch (_: IOException) {
        null
    } ?: throw unreadable()
    if (bytes.size > MAX_BYTES) throw ApiException(0, "avatar_size", "Image trop lourde (10 Mo au plus).")
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
    val options = BitmapFactory.Options().apply {
        inSampleSize = maxOf(1, minOf(bounds.outWidth, bounds.outHeight) / (SIDE * 2))
    }
    val source = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options) ?: throw unreadable()
    val side = minOf(source.width, source.height)
    val left = (source.width - side) / 2
    val top = (source.height - side) / 2
    val square = createBitmap(SIDE, SIDE)
    Canvas(square).run {
        // Un PNG transparent devient un JPEG lisible.
        drawColor(Color.WHITE)
        rotate(ExifInterface(bytes.inputStream()).rotationDegrees.toFloat(), SIDE / 2f, SIDE / 2f)
        drawBitmap(source, Rect(left, top, left + side, top + side), Rect(0, 0, SIDE, SIDE), Paint(Paint.FILTER_BITMAP_FLAG))
    }
    val jpeg = ByteArrayOutputStream().also { square.compress(Bitmap.CompressFormat.JPEG, 85, it) }.toByteArray()
    return "data:image/jpeg;base64," + Base64.encodeToString(jpeg, Base64.NO_WRAP)
}

private fun unreadable() = ApiException(0, "avatar_read", "Impossible de lire cette image.")
