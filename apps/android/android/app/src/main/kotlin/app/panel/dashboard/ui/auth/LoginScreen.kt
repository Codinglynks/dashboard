package app.panel.dashboard.ui.auth

import androidx.compose.animation.AnimatedContent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import app.panel.dashboard.R
import app.panel.dashboard.data.model.InvitationInfo
import app.panel.dashboard.data.model.LoginResult
import app.panel.dashboard.data.model.Ok
import app.panel.dashboard.data.repo.encode
import app.panel.dashboard.ui.components.CheckRow
import app.panel.dashboard.ui.components.ChoiceGroup
import app.panel.dashboard.ui.components.ErrorBox
import app.panel.dashboard.ui.components.FormError
import app.panel.dashboard.ui.components.LoadingBox
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.LocalNotify
import app.panel.dashboard.ui.components.PanelField
import app.panel.dashboard.ui.components.PasswordField
import app.panel.dashboard.ui.components.SubmitButton
import app.panel.dashboard.ui.components.fadeThrough
import app.panel.dashboard.ui.components.rememberAction
import app.panel.dashboard.ui.components.rememberLoader
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray

private enum class Method(val label: String) { SCHOOL("École Directe"), PANEL("Compte Panel") }

private val METHODS = Method.entries.map { it to it.label }

@Composable
fun LoginScreen() {
    val container = LocalContainer.current
    val config = rememberLoader("auth-config") { container.session.config() }
    var invitation by rememberSaveable { mutableStateOf<String?>(null) }
    invitation?.let { token ->
        return InvitationScreen(token, config.data?.edServerEnabled == true) { invitation = null }
    }
    var method by rememberSaveable { mutableStateOf(Method.SCHOOL) }
    var pasting by remember { mutableStateOf(false) }
    val done: suspend () -> Unit = { container.session.refresh() }

    AuthLayout("Panel", "Notes, devoirs, agenda et mails au même endroit.") {
        val data = config.data
        val error = config.error
        when {
            data == null && error != null -> ErrorBox(error, config::reload)
            data == null -> LoadingBox()
            else -> {
                if (data.edServerEnabled) ChoiceGroup(METHODS, method, { method = it })
                AnimatedContent(data.edServerEnabled && method == Method.SCHOOL, transitionSpec = { fadeThrough() }, label = "connexion") { school ->
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        if (school) EcoleDirecteForm(SchoolFormMode.LOGIN, done) else PanelLoginForm(done)
                    }
                }
                TextButton({ pasting = true }, Modifier.heightIn(min = 48.dp)) { Text("J’ai un lien d’invitation") }
                FinePrint(privacyText("En vous connectant, vous acceptez la ", "."))
            }
        }
    }
    if (pasting) {
        InvitationDialog(
            onToken = {
                invitation = it
                pasting = false
            },
            onClose = { pasting = false },
        )
    }
}

@Composable
private fun PanelLoginForm(onDone: suspend () -> Unit) {
    val api = LocalContainer.current.api
    val action = rememberAction()
    var username by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var challenge by remember { mutableStateOf<String?>(null) }
    val ready = username.isNotBlank() && password.isNotEmpty()
    val submit = {
        if (ready) {
            action.run {
                val result = api.postAttested<LoginResult>(
                    "/api/auth/login",
                    buildJsonObject {
                        put("username", username.trim())
                        put("password", password)
                    },
                )
                if (result.status == "totp_required") challenge = result.challengeId else onDone()
            }
        }
    }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        PanelField(
            "Nom d’utilisateur",
            username,
            { username = it },
            icon = R.drawable.ic_person,
            capitalization = KeyboardCapitalization.None,
            autofill = ContentType.Username,
        )
        PasswordField("Mot de passe", password, { password = it }, onDone = submit)
        FormError(action.error)
        SubmitButton("Se connecter", submit, Modifier.fillMaxWidth(), action.busy, ready)
    }
    challenge?.let { id ->
        TotpDialog(
            onSubmit = { code ->
                api.post<LoginResult>(
                    "/api/auth/login/totp",
                    buildJsonObject {
                        put("challengeId", id)
                        put("code", code)
                    },
                )
                challenge = null
                // Par le formulaire : fermer cette fenêtre annule ce qu'elle a lancé.
                action.run { onDone() }
            },
            onClose = { challenge = null },
        )
    }
}

/** Jeton d'un lien `…/invite/<jeton>`, ou le jeton seul. */
fun invitationToken(text: String): String? =
    text.trim().substringAfterLast("/invite/").substringBefore('?').substringBefore('#').trim('/')
        .takeIf { Regex("[A-Za-z0-9_-]{16,}").matches(it) }

@Composable
private fun InvitationDialog(onToken: (String) -> Unit, onClose: () -> Unit) {
    var link by remember { mutableStateOf("") }
    val token = invitationToken(link)
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("Lien d’invitation") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("Collez le lien reçu pour créer votre compte ou choisir un nouveau mot de passe.")
                PanelField(
                    "Lien reçu",
                    link,
                    { link = it },
                    icon = R.drawable.ic_link,
                    keyboard = KeyboardType.Uri,
                    error = "Ce lien n’est pas une invitation à Panel.".takeIf { link.isNotBlank() && token == null },
                    onDone = { token?.let(onToken) },
                )
            }
        },
        confirmButton = { TextButton({ token?.let(onToken) }, enabled = token != null) { Text("Continuer") } },
        dismissButton = { TextButton(onClose) { Text("Annuler") } },
    )
}

private val PROVIDERS = mapOf("password" to "Mot de passe", "ecoledirecte" to "École Directe", "google" to "Google")

@Composable
private fun InvitationScreen(token: String, withSchool: Boolean, onClose: () -> Unit) {
    val container = LocalContainer.current
    val notify = LocalNotify.current
    val info = rememberLoader("invitation", token) {
        container.api.get<InvitationInfo>("/api/auth/invitation/${encode(token)}")
    }
    val invitation = info.data
    if (invitation == null) {
        val offline = info.error?.isOffline == true
        when {
            info.error == null -> AuthLayout("Invitation", null) { LoadingBox() }
            offline -> AuthLayout("Invitation", null) { ErrorBox(info.error!!, info::reload) }
            else -> AuthLayout("Lien invalide", "Les liens d’invitation sont à usage unique et expirent.") {
                FormError("Ce lien est invalide, expiré ou déjà utilisé.")
                SubmitButton("Retour à la connexion", onClose, Modifier.fillMaxWidth())
            }
        }
        return
    }
    val reset = invitation.kind == "reset"
    var method by rememberSaveable { mutableStateOf(if (withSchool && !reset) Method.SCHOOL else Method.PANEL) }
    AuthLayout(
        if (reset) "Nouveau mot de passe" else "Créer votre compte",
        when {
            reset -> "Choisissez un nouveau mot de passe (8 caractères minimum)."
            method == Method.SCHOOL -> "Connectez-vous avec École Directe : votre compte est créé et rattaché en une étape."
            else -> "Vous pourrez ensuite rattacher Google et École Directe dans les paramètres."
        },
        footer = { TextButton(onClose, Modifier.heightIn(min = 48.dp)) { Text("Retour à la connexion") } },
    ) {
        if (withSchool && !reset) ChoiceGroup(METHODS, method, { method = it })
        if (method == Method.SCHOOL) {
            EcoleDirecteForm(SchoolFormMode.REGISTER, { container.session.refresh() }, invitation = token)
        } else {
            NewAccountForm(token, invitation, reset) {
                if (reset) {
                    notify("Mot de passe modifié. Vous pouvez vous connecter.")
                    onClose()
                } else {
                    container.session.refresh()
                }
            }
        }
    }
}

@Composable
private fun NewAccountForm(token: String, info: InvitationInfo, reset: Boolean, onDone: suspend () -> Unit) {
    val api = LocalContainer.current.api
    val action = rememberAction()
    var name by rememberSaveable { mutableStateOf("") }
    var username by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var accepted by rememberSaveable { mutableStateOf(false) }
    var unlink by remember { mutableStateOf(emptySet<String>()) }
    val withUsername = !reset || info.needsUsername
    val ready = password.length >= 8 && (!withUsername || username.isNotBlank()) && (reset || (name.isNotBlank() && accepted))
    val submit = {
        if (ready) {
            action.run {
                api.postAttested<Ok>(
                    if (reset) "/api/auth/reset-password" else "/api/auth/register",
                    buildJsonObject {
                        put("token", token)
                        put("password", password)
                        if (withUsername) put("username", username.trim())
                        if (reset) {
                            putJsonArray("unlink") { unlink.forEach { add(JsonPrimitive(it)) } }
                        } else {
                            put("displayName", name.trim())
                            put("acceptPrivacy", accepted)
                        }
                    },
                )
                onDone()
            }
        }
    }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (!reset) {
            PanelField(
                "Nom affiché",
                name,
                { name = it },
                icon = R.drawable.ic_account_circle,
                capitalization = KeyboardCapitalization.Words,
                autofill = ContentType.PersonFullName,
            )
        }
        if (withUsername) {
            PanelField(
                "Nom d’utilisateur",
                username,
                { username = it },
                icon = R.drawable.ic_person,
                capitalization = KeyboardCapitalization.None,
                autofill = ContentType.NewUsername,
            )
        }
        PasswordField("Mot de passe", password, { password = it }, hint = "8 caractères minimum.", isNew = true, onDone = submit)
        if (info.identities.isNotEmpty()) {
            Text("Autres méthodes de connexion à ce compte : décochez celles que vous ne reconnaissez pas.")
            info.identities.forEach { identity ->
                CheckRow(
                    listOfNotNull(PROVIDERS[identity.provider] ?: identity.provider, identity.label).joinToString(" · "),
                    identity.id !in unlink,
                    { keep -> unlink = if (keep) unlink - identity.id else unlink + identity.id },
                )
            }
        }
        if (!reset) PrivacyCheck(accepted) { accepted = it }
        FormError(action.error)
        SubmitButton(if (reset) "Enregistrer" else "Créer mon compte", submit, Modifier.fillMaxWidth(), action.busy, ready)
    }
}
