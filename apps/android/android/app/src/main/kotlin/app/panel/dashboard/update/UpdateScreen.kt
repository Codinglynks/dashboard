package app.panel.dashboard.update

import androidx.annotation.StringRes
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import app.panel.dashboard.R
import java.util.Date

data class UpdateUi(
    val state: UpdateState,
    /** Panel exige une version plus récente : l'écran remplace l'application. */
    val required: Boolean,
    val notifications: Boolean,
)

class UpdateActions(
    val back: () -> Unit,
    val check: () -> Unit,
    val install: () -> Unit,
    val setNightly: (Boolean) -> Unit,
    val openInstallSettings: () -> Unit,
    val enableNotifications: () -> Unit,
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun UpdateScreen(ui: UpdateUi, actions: UpdateActions) {
    val scroll = TopAppBarDefaults.pinnedScrollBehavior()
    Scaffold(
        modifier = Modifier.nestedScroll(scroll.nestedScrollConnection),
        topBar = {
            if (!ui.required) {
                TopAppBar(
                    title = { Text(stringResource(R.string.update_title)) },
                    navigationIcon = {
                        IconButton(onClick = actions.back) {
                            Icon(painterResource(R.drawable.ic_arrow_back), stringResource(R.string.update_back))
                        }
                    },
                    scrollBehavior = scroll,
                )
            }
        },
    ) { insets ->
        Box(
            modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(insets),
            contentAlignment = Alignment.TopCenter,
        ) {
            Column(
                modifier = Modifier.widthIn(max = 600.dp).padding(horizontal = 16.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                if (ui.required) RequiredHeader(ui.state.installed) else InstalledCard(ui.state, actions)
                ui.state.failure?.let { FailureCard(it) }
                if (!ui.state.canInstall) PermissionCard(actions)
                val candidate = ui.state.candidate
                if (candidate != null) {
                    CandidateCard(ui.state, candidate, actions)
                } else if (ui.required) {
                    SearchButton(ui.state, actions)
                }
                if (!ui.required) Options(ui, actions)
            }
        }
    }
}

@Composable
private fun RequiredHeader(installed: String) = Column(
    modifier = Modifier.fillMaxWidth().padding(top = 48.dp, bottom = 16.dp),
    horizontalAlignment = Alignment.CenterHorizontally,
    verticalArrangement = Arrangement.spacedBy(16.dp),
) {
    Icon(
        painterResource(R.drawable.ic_system_update),
        contentDescription = null,
        modifier = Modifier.size(48.dp),
        tint = MaterialTheme.colorScheme.primary,
    )
    Text(
        stringResource(R.string.update_required_title),
        modifier = Modifier.semantics { heading() },
        style = MaterialTheme.typography.headlineMedium,
        textAlign = TextAlign.Center,
    )
    Text(
        stringResource(R.string.update_required_text, installed),
        style = MaterialTheme.typography.bodyLarge,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        textAlign = TextAlign.Center,
    )
}

@Composable
private fun InstalledCard(state: UpdateState, actions: UpdateActions) = SectionCard {
    Text(
        stringResource(R.string.update_installed_version, state.installed),
        style = MaterialTheme.typography.titleMedium,
    )
    if (state.status == Status.IDLE && state.lastCheck > 0 && state.failure == null) {
        Secondary(stringResource(R.string.update_up_to_date))
    }
    Secondary(lastCheck(state.lastCheck))
    Spacer(Modifier.size(8.dp))
    SearchButton(state, actions)
}

@Composable
private fun SearchButton(state: UpdateState, actions: UpdateActions) {
    val checking = state.status == Status.CHECKING
    val busy = checking || state.status == Status.DOWNLOADING || state.status == Status.INSTALLING
    FilledTonalButton(onClick = actions.check, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
        if (checking) ButtonProgress()
        val label = when {
            checking -> R.string.update_checking
            state.failure != null -> R.string.update_retry
            else -> R.string.update_check
        }
        Text(stringResource(label))
    }
}

@Composable
private fun FailureCard(failure: Failure) = Card(
    modifier = Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite },
    colors = CardDefaults.cardColors(
        containerColor = MaterialTheme.colorScheme.errorContainer,
        contentColor = MaterialTheme.colorScheme.onErrorContainer,
    ),
) {
    Text(stringResource(failureText(failure)), Modifier.padding(16.dp))
}

@Composable
private fun PermissionCard(actions: UpdateActions) = SectionCard {
    CardTitle(stringResource(R.string.update_permission_title))
    Secondary(stringResource(R.string.update_permission_text))
    Spacer(Modifier.size(8.dp))
    Button(onClick = actions.openInstallSettings, modifier = Modifier.fillMaxWidth()) {
        Text(stringResource(R.string.update_open_settings))
    }
}

@Composable
private fun CandidateCard(state: UpdateState, candidate: UpdateManifest, actions: UpdateActions) = SectionCard {
    val nightly = candidate.channel == Channel.NIGHTLY
    Text(
        stringResource(if (nightly) R.string.update_new_nightly else R.string.update_new_release),
        style = MaterialTheme.typography.labelLarge,
        color = MaterialTheme.colorScheme.primary,
    )
    Text(
        stringResource(R.string.update_version, candidate.versionName),
        modifier = Modifier.semantics { heading() },
        style = MaterialTheme.typography.titleLarge,
    )
    when (state.status) {
        Status.DOWNLOADING -> {
            Secondary(
                stringResource(
                    R.string.update_progress,
                    UpdateTexts.megabytes(minOf(state.downloaded, candidate.size)),
                    UpdateTexts.megabytes(candidate.size),
                ),
            )
            LinearProgressIndicator(
                progress = { (state.downloaded.toFloat() / candidate.size).coerceIn(0f, 1f) },
                modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
            )
        }
        Status.CONFIRMING -> Secondary(stringResource(R.string.update_confirm))
        else -> Secondary(stringResource(R.string.update_size, UpdateTexts.megabytes(candidate.size)))
    }
    when (state.status) {
        Status.CHECKING -> PrimaryButton(R.string.update_checking, busy = true) {}
        Status.IDLE, Status.AVAILABLE ->
            PrimaryButton(
                if (state.failure == null) R.string.update_download else R.string.update_retry,
                onClick = actions.check,
            )
        Status.READY, Status.CONFIRMING -> {
            PrimaryButton(R.string.update_install, enabled = state.canInstall, onClick = actions.install)
            Secondary(stringResource(R.string.update_closes))
        }
        Status.INSTALLING -> PrimaryButton(R.string.update_installing, busy = true) {}
        Status.DOWNLOADING -> Unit
    }
    Notes(candidate.notes)
}

@Composable
private fun PrimaryButton(
    @StringRes label: Int,
    enabled: Boolean = true,
    busy: Boolean = false,
    onClick: () -> Unit,
) = Button(
    onClick = onClick,
    enabled = enabled && !busy,
    modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
) {
    if (busy) ButtonProgress()
    Text(stringResource(label))
}

@Composable
private fun ButtonProgress() = CircularProgressIndicator(
    modifier = Modifier.padding(end = ButtonDefaults.IconSpacing).size(ButtonDefaults.IconSize),
    strokeWidth = 2.dp,
)

@Composable
private fun Notes(markdown: String) {
    val whatsNew = stringResource(R.string.update_whats_new)
    val blocks = remember(markdown, whatsNew) { ReleaseNotes.parse(markdown, whatsNew) }
    if (blocks.isEmpty()) return
    HorizontalDivider(Modifier.padding(vertical = 12.dp))
    CardTitle(stringResource(R.string.update_notes))
    for (block in blocks) {
        when (block) {
            is NoteBlock.Heading -> Text(
                block.text,
                modifier = Modifier.padding(top = 8.dp).semantics { heading() },
                style = MaterialTheme.typography.titleSmall,
            )
            is NoteBlock.Paragraph -> Secondary(block.text)
            is NoteBlock.Item -> Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Secondary("•")
                Secondary(block.text)
            }
        }
    }
}

@Composable
private fun Options(ui: UpdateUi, actions: UpdateActions) = Column {
    Text(
        stringResource(R.string.update_options),
        modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp).semantics { heading() },
        style = MaterialTheme.typography.titleSmall,
        color = MaterialTheme.colorScheme.primary,
    )
    val colors = ListItemDefaults.colors(containerColor = Color.Transparent)
    val state = ui.state
    ListItem(
        headlineContent = { Text(stringResource(R.string.update_nightly)) },
        modifier = Modifier.toggleable(
            value = state.nightly,
            enabled = state.status != Status.INSTALLING,
            role = Role.Switch,
            onValueChange = actions.setNightly,
        ),
        supportingContent = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(stringResource(R.string.update_nightly_text))
                if (state.waitsForRelease) Text(stringResource(R.string.update_waits_for_release))
            }
        },
        trailingContent = {
            Switch(checked = state.nightly, onCheckedChange = null, enabled = state.status != Status.INSTALLING)
        },
        colors = colors,
    )
    ListItem(
        headlineContent = { Text(stringResource(R.string.update_notifications)) },
        supportingContent = {
            Text(
                stringResource(
                    if (ui.notifications) R.string.update_notifications_on else R.string.update_notifications_off,
                ),
            )
        },
        trailingContent = if (ui.notifications) {
            null
        } else {
            { TextButton(onClick = actions.enableNotifications) { Text(stringResource(R.string.update_enable)) } }
        },
        colors = colors,
    )
}

@Composable
private fun SectionCard(content: @Composable ColumnScope.() -> Unit) = Card(Modifier.fillMaxWidth()) {
    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp), content = content)
}

@Composable
private fun CardTitle(text: String) =
    Text(text, Modifier.semantics { heading() }, style = MaterialTheme.typography.titleMedium)

@Composable
private fun Secondary(text: String) =
    Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)

@Composable
private fun lastCheck(time: Long): String {
    if (time == 0L) return stringResource(R.string.update_never_checked)
    val (day, hour) = UpdateTexts.dayAndHour(Date(time), Date())
    return stringResource(
        R.string.update_last_check,
        if (day == null) stringResource(R.string.update_today) else stringResource(R.string.update_on_day, day),
        hour,
    )
}

@StringRes
private fun failureText(failure: Failure): Int = when (failure) {
    Failure.NETWORK -> R.string.failure_network
    Failure.STORAGE -> R.string.failure_storage
    Failure.CORRUPT -> R.string.failure_corrupt
    Failure.REJECTED -> R.string.failure_rejected
    Failure.CANCELLED -> R.string.failure_cancelled
    Failure.INSTALL -> R.string.failure_install
}
