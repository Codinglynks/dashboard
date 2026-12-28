package app.panel.dashboard.ui.auth

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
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
import app.panel.dashboard.data.api.ApiException
import app.panel.dashboard.data.model.LoginResult
import app.panel.dashboard.data.model.Ok
import app.panel.dashboard.data.model.SchoolStatus
import app.panel.dashboard.ui.components.CheckRow
import app.panel.dashboard.ui.components.ChoiceGroup
import app.panel.dashboard.ui.components.FormError
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.PanelField
import app.panel.dashboard.ui.components.PasswordField
import app.panel.dashboard.ui.components.SubmitButton
import app.panel.dashboard.ui.components.rememberAction
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

enum class SchoolFormMode(val path: String, val answerPath: String, val submit: String) {
    LOGIN("/api/auth/ecoledirecte/login", "/api/auth/ecoledirecte/mfa", "Se connecter"),
    LINK("/api/ecoledirecte/link", "/api/ecoledirecte/link/mfa", "Rattacher École Directe"),
    REGISTER("/api/auth/ecoledirecte/register", "/api/auth/ecoledirecte/register/mfa", "Créer mon compte"),
}

/**
 * Connexion, rattachement ou création de compte avec École Directe, QCM et code TOTP compris. Le mot de passe reste en
 * mémoire le temps de la saisie ; Panel ne l'enregistre que si la case est cochée, après l'avertissement.
 */
@Composable
fun EcoleDirecteForm(
    mode: SchoolFormMode,
    onDone: suspend () -> Unit,
    modifier: Modifier = Modifier,
    invitation: String? = null,
    passwordSaved: Boolean = false,
) {
    val api = LocalContainer.current.api
    val action = rememberAction()
    var username by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var accepted by rememberSaveable { mutableStateOf(false) }
    var remember by rememberSaveable { mutableStateOf(passwordSaved) }
    var warning by remember { mutableStateOf(false) }
    var question by remember { mutableStateOf<LoginResult?>(null) }
    var totp by remember { mutableStateOf<String?>(null) }

    suspend fun finish(result: LoginResult) {
        when (result.status) {
            "ecoledirecte_mfa" -> question = result
            "totp_required" -> totp = result.challengeId
            else -> {
                password = ""
                onDone()
            }
        }
    }

    fun JsonObjectBuilder.saving() {
        if (mode == SchoolFormMode.LINK) put("rememberPassword", remember)
    }

    val ready = username.isNotBlank() && password.isNotEmpty() && (mode != SchoolFormMode.REGISTER || accepted)
    val submit = {
        if (ready) {
            action.run {
                val body = buildJsonObject {
                    put("identifiant", username.trim())
                    put("password", password)
                    saving()
                    if (mode == SchoolFormMode.REGISTER) {
                        put("token", invitation)
                        put("acceptPrivacy", accepted)
                    }
                }
                val result = try {
                    api.post<LoginResult>(mode.path, body)
                } catch (error: ApiException) {
                    if (error.code != "invalid_credentials") throw error
                    throw ApiException(
                        error.status,
                        error.code,
                        "${error.message}. Vérifiez votre identifiant et votre mot de passe. Vérifiez aussi si vous n’avez pas " +
                            "reçu un e-mail d’École Directe : il bloque parfois la connexion.",
                    )
                }
                finish(result)
            }
        }
    }

    Column(modifier.fillMaxWidth(), Arrangement.spacedBy(12.dp)) {
        PanelField(
            "Identifiant École Directe",
            username,
            { username = it },
            icon = R.drawable.ic_person,
            capitalization = KeyboardCapitalization.None,
            autofill = ContentType.Username,
        )
        PasswordField("Mot de passe École Directe", password, { password = it }, onDone = submit)
        if (mode == SchoolFormMode.LINK) {
            CheckRow("Enregistrer le mot de passe", remember, { if (it) warning = true else remember = false })
        }
        Text(
            (
                if (mode == SchoolFormMode.LINK && remember) {
                    "Transmis à École Directe et enregistré, chiffré, sur le serveur de Panel."
                } else {
                    "Transmis à École Directe, jamais enregistré."
                }
                ) + " École Directe peut vous envoyer un e-mail pour autoriser cette connexion : il faudra sûrement l’accepter " +
                "(« Autoriser la connexion »), puis vous reconnecter.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        if (mode == SchoolFormMode.REGISTER) PrivacyCheck(accepted) { accepted = it }
        FormError(action.error)
        SubmitButton(mode.submit, submit, Modifier.fillMaxWidth(), action.busy, ready)
    }

    if (warning) {
        SavePasswordWarning(
            onConfirm = {
                remember = true
                warning = false
            },
            onClose = { warning = false },
        )
    }
    question?.let { asked ->
        SchoolQuestionSheet(
            asked,
            onAnswer = { choice ->
                val result = try {
                    api.post<LoginResult>(
                        mode.answerPath,
                        buildJsonObject {
                            put("challengeId", asked.challengeId)
                            put("choice", choice)
                            put("password", password)
                            saving()
                        },
                    )
                } catch (error: ApiException) {
                    action.error = "${error.message}. Recommencez la connexion pour obtenir une nouvelle question."
                    null
                }
                question = null
                // Suite confiée au formulaire : fermer cette fenêtre annule ce qu'elle a lancé.
                if (result != null) action.run { finish(result) }
            },
            onClose = { question = null },
        )
    }
    totp?.let { challenge ->
        TotpDialog(
            onSubmit = { code ->
                api.post<LoginResult>(
                    "/api/auth/login/totp",
                    buildJsonObject {
                        put("challengeId", challenge)
                        put("code", code)
                    },
                )
                totp = null
                action.run {
                    password = ""
                    onDone()
                }
            },
            onClose = { totp = null },
        )
    }
}

@Composable
private fun SavePasswordWarning(onConfirm: () -> Unit, onClose: () -> Unit) = AlertDialog(
    onDismissRequest = onClose,
    title = { Text("Enregistrer le mot de passe") },
    text = {
        Text(
            "Votre mot de passe École Directe sera conservé, chiffré, sur le serveur de Panel, pour vous reconnecter " +
                "automatiquement quand la session expire.\n\n" +
                "• Toute personne ayant accès au serveur et à sa clé de chiffrement (l’administrateur de cette instance, ou un " +
                "attaquant en cas de fuite) pourrait le lire et se connecter à votre compte École Directe.\n" +
                "• Si vous utilisez ce mot de passe ailleurs, ces comptes seraient aussi exposés.\n" +
                "• Panel se connectera à École Directe en votre nom, sans vous le redemander.\n\n" +
                "Vous pouvez l’oublier à tout moment dans Paramètres, École Directe. Il est aussi effacé si École Directe le refuse.",
        )
    },
    confirmButton = { TextButton(onConfirm) { Text("Enregistrer") } },
    dismissButton = { TextButton(onClose) { Text("Annuler") } },
)

/** Rattachement ou reconnexion de Pronote. Le mot de passe sert une fois : Pronote rend un jeton propre à Panel. */
@Composable
fun PronoteForm(onDone: suspend () -> Unit, modifier: Modifier = Modifier, known: SchoolStatus? = null) {
    val api = LocalContainer.current.api
    val action = rememberAction()
    var url by rememberSaveable { mutableStateOf(known?.url.orEmpty()) }
    var kind by rememberSaveable { mutableStateOf(known?.kind ?: "student") }
    var username by rememberSaveable { mutableStateOf(known?.username.orEmpty()) }
    var password by remember { mutableStateOf("") }
    val ready = url.isNotBlank() && username.isNotBlank() && password.isNotEmpty()
    val submit = {
        if (ready) {
            action.run {
                api.post<Ok>(
                    "/api/pronote/link",
                    buildJsonObject {
                        put("url", url.trim())
                        put("kind", kind)
                        put("identifiant", username.trim())
                        put("password", password)
                    },
                )
                password = ""
                onDone()
            }
        }
    }
    Column(modifier.fillMaxWidth(), Arrangement.spacedBy(12.dp)) {
        ChoiceGroup(listOf("student" to "Élève", "parent" to "Parent"), kind, { kind = it })
        PanelField(
            "Adresse de l’espace Pronote",
            url,
            { url = it },
            icon = R.drawable.ic_link,
            keyboard = KeyboardType.Uri,
            capitalization = KeyboardCapitalization.None,
        )
        PanelField(
            "Identifiant Pronote",
            username,
            { username = it },
            icon = R.drawable.ic_person,
            capitalization = KeyboardCapitalization.None,
            autofill = ContentType.Username,
        )
        PasswordField("Mot de passe Pronote", password, { password = it }, onDone = submit)
        Text(
            "Transmis à Pronote uniquement, jamais enregistré. L’adresse est celle de la page de connexion de votre espace " +
                "(identifiants Pronote, pas ceux de l’ENT).",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        FormError(action.error)
        SubmitButton("Rattacher Pronote", submit, Modifier.fillMaxWidth(), action.busy, ready)
    }
}
