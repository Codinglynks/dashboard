package app.panel.dashboard.ui.mail

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.Button
import androidx.compose.material3.InputChip
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import app.panel.dashboard.R
import app.panel.dashboard.data.model.Ok
import app.panel.dashboard.data.model.Recipient
import app.panel.dashboard.domain.filterRecipients
import app.panel.dashboard.ui.components.CheckRow
import app.panel.dashboard.ui.components.ConfirmDialog
import app.panel.dashboard.ui.components.FormError
import app.panel.dashboard.ui.components.LoadingBox
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.LocalNotify
import app.panel.dashboard.ui.components.Notice
import app.panel.dashboard.ui.components.Page
import app.panel.dashboard.ui.components.PageColumn
import app.panel.dashboard.ui.components.PanelField
import app.panel.dashboard.ui.components.PanelIcon
import app.panel.dashboard.ui.components.PanelSheet
import app.panel.dashboard.ui.components.SchoolErrorBox
import app.panel.dashboard.ui.components.SecondaryButton
import app.panel.dashboard.ui.components.SubmitButton
import app.panel.dashboard.ui.components.Tone
import app.panel.dashboard.ui.components.rememberAction
import app.panel.dashboard.ui.components.rememberLoader
import app.panel.dashboard.ui.navigation.LocalNavigator
import app.panel.dashboard.ui.navigation.MailComposeRoute
import app.panel.dashboard.ui.navigation.SchoolComposeRoute
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

private const val MAX_RECIPIENTS = 20
private const val MAX_SUBJECT = 200
private const val MAX_SCHOOL_BODY = 10_000
private const val MAX_MAIL_BODY = 20_000

/** Page d'écriture : « Envoyer » en haut, et une confirmation avant de perdre un texte commencé. */
@Composable
private fun ComposePage(
    title: String,
    subject: String,
    onSubject: (String) -> Unit,
    body: String,
    onBody: (String) -> Unit,
    maxBody: Int,
    canSend: Boolean,
    onSend: suspend () -> Unit,
    recipients: @Composable () -> Unit,
) {
    val navigator = LocalNavigator.current
    val action = rememberAction()
    var leaving by remember { mutableStateOf(false) }
    val leave = { if (body.isBlank()) navigator.back() else leaving = true }
    BackHandler(body.isNotBlank()) { leaving = true }
    Page(
        title,
        onBack = leave,
        actions = {
            Button({ action.run(onSend) }, Modifier.padding(end = 8.dp), enabled = canSend && !action.busy && subject.isNotBlank() && body.isNotBlank()) {
                if (action.busy) LoadingIndicator(Modifier.size(24.dp)) else Text("Envoyer")
            }
        },
    ) { padding ->
        PageColumn(padding, spacing = 12.dp) {
            FormError(action.error)
            recipients()
            PanelField("Objet", subject, { onSubject(it.take(MAX_SUBJECT)) })
            PanelField("Message", body, { onBody(it.take(maxBody)) }, singleLine = false, minLines = 10, maxLines = Int.MAX_VALUE)
        }
    }
    if (leaving) {
        ConfirmDialog(
            "Abandonner ce message ?",
            "Votre texte ne sera pas enregistré.",
            "Abandonner",
            {
                leaving = false
                navigator.back()
            },
            { leaving = false },
        )
    }
}

/** Nouveau message École Directe, ou réponse. */
@Composable
fun SchoolComposeScreen(route: SchoolComposeRoute) {
    val school = LocalContainer.current.school
    val navigator = LocalNavigator.current
    val notify = LocalNotify.current
    val loader = rememberLoader("recipients") { school.recipients() }
    val list = loader.data
    val sender = list?.find { it.id == route.toId && it.type == route.toRole }
    var chosen by rememberSaveable { mutableStateOf(emptyList<String>()) }
    var started by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(sender) {
        // L'expéditeur est choisi d'office, une seule fois : on peut le retirer.
        if (sender != null && !started) {
            chosen = listOf(sender.key)
            started = true
        }
    }
    var subject by rememberSaveable { mutableStateOf(route.subject) }
    var body by rememberSaveable { mutableStateOf("") }
    var picking by rememberSaveable { mutableStateOf(false) }
    val recipients = list.orEmpty().filter { it.key in chosen }
    ComposePage(
        if (route.isReply) "Répondre" else "Nouveau message",
        subject, { subject = it }, body, { body = it }, MAX_SCHOOL_BODY,
        canSend = recipients.isNotEmpty(),
        onSend = {
            school.sendMessage(recipients, subject.trim(), body)
            navigator.back()
            notify("Message envoyé.")
        },
    ) {
        val error = loader.error
        when {
            list == null && error != null -> SchoolErrorBox(error, loader::reload)
            list == null -> LoadingBox()
            list.isEmpty() -> Notice("Votre établissement ne vous permet d’écrire à personne depuis École Directe.")
            else -> Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                if (route.isReply && sender == null) {
                    Notice("L’expéditeur ne fait pas partie des personnes à qui vous pouvez écrire.", tone = Tone.INFO)
                }
                Text("Destinataires", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    recipients.forEach { person ->
                        InputChip(
                            selected = true,
                            onClick = { chosen = chosen - person.key },
                            label = { Text(person.name) },
                            trailingIcon = { PanelIcon(R.drawable.ic_close, "Retirer", Modifier.size(18.dp)) },
                        )
                    }
                    SecondaryButton("Choisir", { picking = true }, icon = R.drawable.ic_group)
                }
            }
        }
    }
    if (picking && list != null) {
        RecipientSheet(list, chosen, { key -> chosen = if (key in chosen) chosen - key else chosen + key }) { picking = false }
    }
}

@Composable
private fun RecipientSheet(list: List<Recipient>, chosen: List<String>, onToggle: (String) -> Unit, onClose: () -> Unit) {
    var search by rememberSaveable { mutableStateOf("") }
    val shown = remember(list, search) { filterRecipients(list, search) }
    PanelSheet(onClose, "Destinataires", "${chosen.size} sur $MAX_RECIPIENTS au maximum") {
        SearchField(search, { search = it }, Modifier.fillMaxWidth(), "Rechercher un destinataire")
        if (shown.isEmpty()) Text("Aucun destinataire trouvé.", color = MaterialTheme.colorScheme.onSurfaceVariant)
        Column {
            shown.forEach { person ->
                val checked = person.key in chosen
                CheckRow(
                    listOfNotNull(person.name, person.detail).joinToString(" • "),
                    checked,
                    { if (checked || chosen.size < MAX_RECIPIENTS) onToggle(person.key) },
                )
            }
        }
        SubmitButton("Valider", onClose, Modifier.fillMaxWidth())
    }
}

/** Nouveau mail Gmail, ou réponse dans sa conversation. */
@Composable
fun MailComposeScreen(route: MailComposeRoute) {
    val api = LocalContainer.current.api
    val navigator = LocalNavigator.current
    val notify = LocalNotify.current
    val edits = LocalMailEdits.current
    var to by rememberSaveable { mutableStateOf(route.to) }
    var subject by rememberSaveable { mutableStateOf(route.subject) }
    var body by rememberSaveable { mutableStateOf("") }
    ComposePage(
        if (route.replyTo != null) "Répondre" else "Nouveau mail",
        subject, { subject = it }, body, { body = it }, MAX_MAIL_BODY,
        canSend = to.isNotBlank(),
        onSend = {
            api.post<Ok>(
                "/api/gmail/send",
                buildJsonObject {
                    put("to", to.trim())
                    put("subject", subject.trim())
                    put("body", body)
                    route.replyTo?.let { put("replyToMessageId", it) }
                },
            )
            edits.stale = true
            navigator.back()
            notify("Mail envoyé.")
        },
    ) {
        PanelField("Destinataire", to, { to = it }, keyboard = KeyboardType.Email, autofill = ContentType.EmailAddress)
    }
}
