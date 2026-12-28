package app.panel.dashboard.ui.startup

import androidx.annotation.DrawableRes
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.DialogProperties
import app.panel.dashboard.R
import app.panel.dashboard.data.model.Announcement
import app.panel.dashboard.domain.fmtDateTime
import app.panel.dashboard.ui.components.PanelIcon
import app.panel.dashboard.ui.components.plannerState

private fun levelOf(announcement: Announcement): Pair<String, Int> = when (announcement.level) {
    "urgent" -> "Urgent" to R.drawable.ic_notification_important
    "important" -> "Important" to R.drawable.ic_warning
    else -> "Information" to R.drawable.ic_campaign
}

/** Annonce des administrateurs. Une annonce urgente ne se ferme qu'avec son bouton. */
@Composable
fun AnnouncementDialog(announcement: Announcement, position: Pair<Int, Int>?, onClose: () -> Unit) {
    val (level, @DrawableRes icon) = levelOf(announcement)
    val zone = plannerState().zone
    AlertDialog(
        onDismissRequest = onClose,
        icon = { PanelIcon(icon) },
        title = { Text(announcement.title) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), Arrangement.spacedBy(12.dp)) {
                Text(
                    listOfNotNull(
                        level,
                        position?.let { (index, total) -> "Annonce $index sur $total" },
                        fmtDateTime(announcement.createdAt, zone),
                    ).joinToString(" · "),
                    style = MaterialTheme.typography.labelLarge,
                )
                Text(announcement.message, style = MaterialTheme.typography.bodyLarge)
            }
        },
        confirmButton = {
            Button(onClose) {
                Text(if (announcement.isUrgent) "J’ai compris" else if (position != null && position.first < position.second) "Suivante" else "Fermer")
            }
        },
        properties = DialogProperties(dismissOnBackPress = !announcement.isUrgent, dismissOnClickOutside = !announcement.isUrgent),
    )
}

/** Annonces urgentes encore actives, gardées en haut de l'application. */
@Composable
fun UrgentBanner(announcements: List<Announcement>, onOpen: (Announcement) -> Unit) = Surface(
    color = MaterialTheme.colorScheme.errorContainer,
    contentColor = MaterialTheme.colorScheme.onErrorContainer,
) {
    Column(Modifier.fillMaxWidth().windowInsetsPadding(WindowInsets.statusBars)) {
        announcements.forEach { announcement ->
            Surface({ onOpen(announcement) }, color = MaterialTheme.colorScheme.errorContainer) {
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 16.dp, vertical = 8.dp),
                    Arrangement.spacedBy(16.dp),
                    Alignment.CenterVertically,
                ) {
                    PanelIcon(R.drawable.ic_notification_important)
                    Column(Modifier.weight(1f)) {
                        Text("Urgent · ${announcement.title}", style = MaterialTheme.typography.titleSmallEmphasized)
                        Text(
                            announcement.message,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            style = MaterialTheme.typography.bodySmall,
                        )
                    }
                    PanelIcon(R.drawable.ic_chevron_right)
                }
            }
        }
    }
}
