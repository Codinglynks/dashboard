package app.panel.dashboard.ui.auth

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import app.panel.dashboard.R
import app.panel.dashboard.data.model.AccountInfo
import app.panel.dashboard.data.model.Ok
import app.panel.dashboard.data.model.TotpSetup
import app.panel.dashboard.ui.components.FormError
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.LocalNotify
import app.panel.dashboard.ui.components.PanelField
import app.panel.dashboard.ui.components.PasswordField
import app.panel.dashboard.ui.components.SecondaryButton
import app.panel.dashboard.ui.components.SubmitButton
import app.panel.dashboard.ui.components.SwitchItem
import app.panel.dashboard.ui.components.openExternally
import app.panel.dashboard.ui.components.rememberAction
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/* Mot de passe et double authentification : Paramètres, et étape obligatoire des administrateurs. */

@Composable
fun Hint(text: String) = Text(
    text,
    style = MaterialTheme.typography.bodyMedium,
    color = MaterialTheme.colorScheme.onSurfaceVariant,
    modifier = Modifier.fillMaxWidth(),
)

@Composable
fun PasswordForm(account: AccountInfo, onDone: () -> Unit) {
    val api = LocalContainer.current.api
    val notify = LocalNotify.current
    val action = rememberAction()
    var current by remember { mutableStateOf("") }
    var username by remember { mutableStateOf("") }
    var next by remember { mutableStateOf("") }
    val ready = next.length >= 8 && if (account.hasPassword) current.isNotEmpty() else username.isNotBlank()
    val submit = {
        if (ready) {
            action.run {
                api.post<Ok>(
                    "/api/account/password",
                    buildJsonObject {
                        if (account.hasPassword) put("currentPassword", current) else put("username", username.trim())
                        put("newPassword", next)
                    },
                )
                current = ""
                next = ""
                notify(if (account.hasPassword) "Mot de passe modifié." else "Mot de passe créé.")
                onDone()
            }
        }
    }
    Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(12.dp)) {
        if (account.hasPassword) {
            PasswordField("Mot de passe actuel", current, { current = it })
        } else {
            PanelField(
                "Nom d’utilisateur",
                username,
                { username = it },
                icon = R.drawable.ic_person,
                capitalization = KeyboardCapitalization.None,
                autofill = ContentType.NewUsername,
            )
        }
        PasswordField(
            if (account.hasPassword) "Nouveau mot de passe" else "Mot de passe",
            next,
            { next = it },
            hint = "8 caractères minimum.",
            isNew = true,
            onDone = submit,
        )
        FormError(action.error)
        SubmitButton(
            if (account.hasPassword) "Changer le mot de passe" else "Créer un mot de passe",
            submit,
            Modifier.fillMaxWidth(),
            action.busy,
            ready,
        )
    }
}

@Composable
fun TotpPanel(account: AccountInfo, isAdmin: Boolean, onDone: () -> Unit) = when {
    !account.hasPassword -> Hint("Créez d’abord un mot de passe pour activer la double authentification.")
    account.totpEnabled -> TotpActive(account, isAdmin, onDone)
    else -> TotpSetupForm(isAdmin, onDone)
}

@Composable
private fun TotpActive(account: AccountInfo, isAdmin: Boolean, onDone: () -> Unit) {
    val container = LocalContainer.current
    val action = rememberAction()
    var password by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var asking by remember { mutableStateOf(false) }
    val ready = password.isNotEmpty() && code.length == 6
    val submit = {
        if (ready) {
            action.run {
                container.api.post<Ok>(
                    "/api/account/totp/disable",
                    buildJsonObject {
                        put("password", password)
                        put("code", code)
                    },
                )
                password = ""
                code = ""
                // Un administrateur doit aussitôt en ajouter une nouvelle : cette étape remplace l'application.
                if (isAdmin) {
                    container.session.updateUser {
                        it.copy(totpSetupRequired = true, adminUnlockSeconds = 0, adminUnlockedByDevice = false, hasTrustedDevice = false)
                    }
                } else {
                    onDone()
                }
            }
        }
    }
    Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(12.dp)) {
        Hint("La double authentification (TOTP) est active.")
        if (isAdmin) {
            SwitchItem(
                "Demander le code à la connexion",
                account.totpLoginRequired,
                { required ->
                    if (!required) {
                        asking = true
                    } else {
                        action.run {
                            container.api.patch<Ok>("/api/account/totp/login", buildJsonObject { put("required", true) })
                            onDone()
                        }
                    }
                },
                text = "Le panel Admin demande toujours le code ou un appareil de confiance, même si cette option est désactivée.",
            )
            Hint(
                "Nouveau téléphone ou nouvelle application ? Confirmez avec votre mot de passe et un code actuel : vous ajouterez " +
                    "la nouvelle application juste après. Vos appareils de confiance seront retirés.",
            )
        }
        PasswordField("Mot de passe", password, { password = it })
        CodeField(code, { code = it }, onDone = submit)
        FormError(action.error)
        SubmitButton(
            if (isAdmin) "Changer d’application" else "Désactiver",
            submit,
            Modifier.fillMaxWidth(),
            action.busy,
            ready,
            destructive = !isAdmin,
        )
    }
    if (asking) {
        TotpDialog(
            text = "Saisissez un code pour ne plus le demander à la connexion, quelle que soit la méthode.",
            onSubmit = { value ->
                container.api.patch<Ok>(
                    "/api/account/totp/login",
                    buildJsonObject {
                        put("required", false)
                        put("code", value)
                    },
                )
                asking = false
                onDone()
            },
            onClose = { asking = false },
        )
    }
}

@Composable
private fun TotpSetupForm(isAdmin: Boolean, onDone: () -> Unit) {
    val api = LocalContainer.current.api
    val context = LocalContext.current
    val action = rememberAction()
    var setup by remember { mutableStateOf<TotpSetup?>(null) }
    var code by remember { mutableStateOf("") }
    Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(12.dp)) {
        val current = setup
        if (current == null) {
            Hint(
                if (isAdmin) {
                    "Obligatoire pour un compte administrateur : un code temporaire protège votre connexion et le panel Admin."
                } else {
                    "Fortement recommandé : protégez votre connexion avec un code temporaire."
                },
            )
            FormError(action.error)
            SubmitButton(
                "Activer la double authentification",
                { action.run { setup = api.post("/api/account/totp/setup") } },
                Modifier.fillMaxWidth(),
                action.busy,
            )
            return@Column
        }
        val submit = {
            if (code.length == 6) {
                action.run {
                    api.post<Ok>("/api/account/totp/enable", buildJsonObject { put("code", code) })
                    setup = null
                    code = ""
                    onDone()
                }
            }
        }
        Hint(
            "Ajoutez ce secret dans votre application d’authentification (Aegis, 1Password, Google Authenticator…), puis " +
                "saisissez le code à 6 chiffres.",
        )
        Surface(shape = RoundedCornerShape(16.dp), color = MaterialTheme.colorScheme.surfaceContainerHighest) {
            SelectionContainer {
                Text(
                    current.secret.chunked(4).joinToString(" "),
                    fontFamily = FontFamily.Monospace,
                    style = MaterialTheme.typography.titleMedium,
                    modifier = Modifier.fillMaxWidth().padding(16.dp),
                )
            }
        }
        SecondaryButton(
            "Ouvrir l’application d’authentification",
            { context.openExternally(current.otpauthUri.toUri()) },
            Modifier.fillMaxWidth(),
            R.drawable.ic_open_in_new,
        )
        CodeField(code, { code = it }, onDone = submit)
        FormError(action.error)
        Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
            TextButton({ setup = null }) { Text("Annuler") }
            SubmitButton("Valider", submit, Modifier.weight(1f), action.busy, code.length == 6)
        }
    }
}
