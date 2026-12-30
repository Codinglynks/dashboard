package app.panel.dashboard.ui.auth

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import app.panel.dashboard.R
import app.panel.dashboard.data.model.LoginResult
import app.panel.dashboard.data.model.Ok
import app.panel.dashboard.ui.components.BusyLabel
import app.panel.dashboard.ui.components.FormError
import app.panel.dashboard.ui.components.ItemGroup
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.PanelField
import app.panel.dashboard.ui.components.PanelIcon
import app.panel.dashboard.ui.components.PanelListItem
import app.panel.dashboard.ui.components.PanelSheet
import app.panel.dashboard.ui.components.PasswordField
import app.panel.dashboard.ui.components.SecondaryButton
import app.panel.dashboard.ui.components.SubmitButton
import app.panel.dashboard.ui.components.rememberAction
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

@Composable
fun TotpDialog(
    onSubmit: suspend (code: String) -> Unit,
    onClose: () -> Unit,
    text: String = "Saisissez le code à 6 chiffres affiché par votre application d’authentification.",
    onUseDevice: (suspend () -> Unit)? = null,
) {
    var code by remember { mutableStateOf("") }
    StepDialog("Authentification à deux facteurs", text, code.length == 6, { onSubmit(code) }, onClose, onUseDevice) { focus, submit ->
        CodeField(code, { code = it }, Modifier.focusRequester(focus), submit)
    }
}

@Composable
fun CodeField(value: String, onChange: (String) -> Unit, modifier: Modifier = Modifier, onDone: (() -> Unit)? = null) = PanelField(
    "Code à 6 chiffres",
    value,
    { text -> onChange(text.filter(Char::isDigit).take(6)) },
    modifier,
    keyboard = KeyboardType.Number,
    autofill = ContentType.SmsOtpCode,
    onDone = onDone,
)

/** Mot de passe redemandé par l'API avant une action sensible. */
@Composable
fun ReauthDialog(onResult: (confirmed: Boolean) -> Unit) {
    val api = LocalContainer.current.api
    var password by remember { mutableStateOf("") }
    StepDialog(
        "Confirmation du mot de passe",
        "Cette action concerne la sécurité de votre compte : saisissez votre mot de passe Panel pour continuer.",
        password.isNotEmpty(),
        {
            api.post<Ok>("/api/account/reauth", buildJsonObject { put("password", password) })
            onResult(true)
        },
        { onResult(false) },
    ) { focus, submit -> PasswordField("Mot de passe", password, { password = it }, Modifier.focusRequester(focus), onDone = submit) }
}

@Composable
private fun StepDialog(
    title: String,
    text: String,
    ready: Boolean,
    onSubmit: suspend () -> Unit,
    onClose: () -> Unit,
    /** Appareil de confiance, à la place de la saisie. */
    onUseDevice: (suspend () -> Unit)? = null,
    field: @Composable (FocusRequester, submit: () -> Unit) -> Unit,
) {
    val action = rememberAction()
    val focus = remember { FocusRequester() }
    val submit = { if (ready) action.run(onSubmit) }
    AlertDialog(
        onDismissRequest = onClose,
        icon = { PanelIcon(R.drawable.ic_shield) },
        title = { Text(title) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), Arrangement.spacedBy(12.dp)) {
                Text(text)
                field(focus, submit)
                if (onUseDevice != null) {
                    SecondaryButton(
                        "Utiliser cet appareil",
                        { action.run(onUseDevice) },
                        Modifier.fillMaxWidth(),
                        R.drawable.ic_key,
                        enabled = !action.busy,
                    )
                }
                FormError(action.error)
            }
        },
        confirmButton = {
            TextButton(submit, enabled = ready && !action.busy) { BusyLabel("Valider", action.busy) }
        },
        dismissButton = { TextButton(onClose) { Text("Annuler") } },
    )
    LaunchedEffect(Unit) { focus.requestFocus() }
}

/** QCM de double authentification d'École Directe : une seule tentative, une mauvaise réponse peut bloquer le compte. */
@Composable
fun SchoolQuestionSheet(challenge: LoginResult, onAnswer: suspend (choice: Int) -> Unit, onClose: () -> Unit) {
    var choice by remember { mutableStateOf<Int?>(null) }
    val action = rememberAction()
    PanelSheet(
        onClose,
        "Authentification à deux facteurs",
        "École Directe vérifie que c’est bien vous. Une mauvaise réponse peut bloquer votre compte.",
    ) {
        Text(challenge.question.orEmpty(), style = MaterialTheme.typography.titleMediumEmphasized)
        ItemGroup(challenge.propositions.withIndex().toList(), Modifier.selectableGroup()) { (index, label), place ->
            PanelListItem(
                label,
                place = place,
                selected = index == choice,
                leading = { RadioButton(index == choice, null) },
                onClick = { choice = index },
            )
        }
        FormError(action.error)
        SubmitButton(
            "Valider",
            { choice?.let { picked -> action.run { onAnswer(picked) } } },
            Modifier.fillMaxWidth().heightIn(min = 56.dp),
            busy = action.busy,
            enabled = choice != null,
        )
    }
}
