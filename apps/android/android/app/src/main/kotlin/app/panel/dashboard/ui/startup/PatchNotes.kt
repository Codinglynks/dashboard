package app.panel.dashboard.ui.startup

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import app.panel.dashboard.BuildConfig
import app.panel.dashboard.R
import app.panel.dashboard.data.model.Release
import app.panel.dashboard.data.model.ReleaseResponse
import app.panel.dashboard.domain.fmtDate
import app.panel.dashboard.domain.includesRelease
import app.panel.dashboard.ui.components.LoaderContent
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.MessageBox
import app.panel.dashboard.ui.components.NoteBullet
import app.panel.dashboard.ui.components.Notice
import app.panel.dashboard.ui.components.Page
import app.panel.dashboard.ui.components.PageColumn
import app.panel.dashboard.ui.components.PanelSheet
import app.panel.dashboard.ui.components.ReleaseNotesText
import app.panel.dashboard.ui.components.SubmitButton
import app.panel.dashboard.ui.components.Tone
import app.panel.dashboard.ui.components.plannerState
import app.panel.dashboard.ui.components.rememberLoader
import app.panel.dashboard.ui.navigation.LocalNavigator
import java.time.Instant

@Composable
private fun publishedOn(release: Release): String? {
    val zone = plannerState().zone
    return release.publishedAt?.let { fmtDate(Instant.parse(it).atZone(zone).toLocalDate()) }
}

@Composable
private fun ReleaseContent(release: Release) {
    if (release.title.isNotBlank()) Text(release.title, style = MaterialTheme.typography.titleMediumEmphasized)
    ReleaseNotesText(release.notes)
    if (release.commits.isNotEmpty()) {
        Text("Commits", Modifier.semantics { heading() }, style = MaterialTheme.typography.titleSmall)
        release.commits.forEach { NoteBullet(it.title) }
    }
}

/** Nouveautés, ouvertes depuis « Plus ». */
@Composable
fun PatchNotesScreen() {
    val container = LocalContainer.current
    val navigator = LocalNavigator.current
    val loader = rememberLoader("release") { container.api.get<ReleaseResponse>("/api/app/release") }
    Page("Nouveautés", onBack = navigator::back, refreshing = loader.refreshing, onRefresh = loader::refresh) { padding ->
        PageColumn(padding) {
            LoaderContent(loader) { data ->
                val release = data.release
                if (release == null) {
                    MessageBox(R.drawable.ic_campaign, "Aucune version publiée")
                } else {
                    Text("Panel ${release.version}", style = MaterialTheme.typography.headlineMediumEmphasized)
                    publishedOn(release)?.let { Text(it, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                    if (!includesRelease(BuildConfig.VERSION_NAME, release.version)) {
                        Notice("Cette version n’est pas encore installée sur cet appareil.", tone = Tone.INFO)
                    }
                    ReleaseContent(release)
                }
            }
        }
    }
}

/** Notes de la version qui vient d'être installée, montrées une fois. */
@Composable
fun NewReleaseSheet(release: Release, onClose: () -> Unit) =
    PanelSheet(onClose, "Panel ${release.version}", publishedOn(release)) {
        ReleaseContent(release)
        SubmitButton("Continuer", onClose, Modifier.fillMaxWidth())
    }
