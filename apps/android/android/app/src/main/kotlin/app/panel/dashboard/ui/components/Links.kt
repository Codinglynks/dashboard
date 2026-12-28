package app.panel.dashboard.ui.components

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.browser.customtabs.CustomTabColorSchemeParams
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.net.toUri
import app.panel.dashboard.AppContainer
import app.panel.dashboard.data.model.HandoffToken

/** Page web, dans l'onglet du navigateur intégré à l'application. */
fun Context.openWeb(url: String, toolbar: Int? = null) {
    val uri = url.toUri()
    if (uri.scheme !in setOf("http", "https")) return openExternally(uri)
    try {
        CustomTabsIntent.Builder()
            .setShowTitle(true)
            .apply {
                if (toolbar != null) {
                    setDefaultColorSchemeParams(CustomTabColorSchemeParams.Builder().setToolbarColor(toolbar).build())
                }
            }
            .build()
            .launchUrl(this, uri)
    } catch (_: ActivityNotFoundException) {
        openExternally(uri)
    }
}

/** Autre application : navigateur, téléphone, messagerie… */
fun Context.openExternally(uri: Uri) {
    if (uri.scheme !in setOf("http", "https", "mailto", "tel", "geo", "otpauth")) return
    try {
        startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (_: ActivityNotFoundException) {
        Toast.makeText(this, "Aucune application ne peut ouvrir ce lien", Toast.LENGTH_SHORT).show()
    }
}

fun privacyUrl(container: AppContainer) = "${container.origin}/privacy"

/**
 * Site ouvert dans le navigateur, déjà connecté au même compte. Google refuse ses pages dans une application : son
 * rattachement passe par là, comme Panel Admin. Le jeton, à usage unique, reste dans le fragment de l'adresse, qui n'est
 * jamais envoyé avec la requête.
 */
suspend fun Context.openSignedIn(container: AppContainer, to: String? = null) {
    val token = container.api.post<HandoffToken>("/api/auth/web-handoff").token
    openExternally("${container.origin}/from-app${if (to == null) "" else "?to=$to"}#$token".toUri())
}
