package app.panel.dashboard.ui.more

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import app.panel.dashboard.R
import app.panel.dashboard.data.model.SchoolDocuments
import app.panel.dashboard.data.model.SchoolLife
import app.panel.dashboard.data.model.SchoolLifeItem
import app.panel.dashboard.domain.capitalized
import app.panel.dashboard.ui.components.Appear
import app.panel.dashboard.ui.components.FileItem
import app.panel.dashboard.ui.components.ItemGroup
import app.panel.dashboard.ui.components.Loader
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.LocalIntegrations
import app.panel.dashboard.ui.components.MessageBox
import app.panel.dashboard.ui.components.Page
import app.panel.dashboard.ui.components.PageColumn
import app.panel.dashboard.ui.components.SchoolErrorBox
import app.panel.dashboard.ui.components.SchoolNotLinked
import app.panel.dashboard.ui.components.SchoolReauthNotice
import app.panel.dashboard.ui.components.SectionTitle
import app.panel.dashboard.ui.components.SkeletonList
import app.panel.dashboard.ui.components.Tag
import app.panel.dashboard.ui.components.rememberLoader
import app.panel.dashboard.ui.navigation.LocalNavigator
import app.panel.dashboard.ui.theme.card

/** Page de l'école en lecture seule : une seule lecture, ses erreurs et la reconnexion. */
@Composable
private fun <T : Any> SchoolPage(title: String, what: String, load: suspend () -> T, content: @Composable (T) -> Unit) {
    val linked = LocalIntegrations.current
    val navigator = LocalNavigator.current
    if (!linked.school.linked) {
        Page(title, onBack = navigator::back) { SchoolNotLinked(what, Modifier.padding(it)) }
        return
    }
    val loader: Loader<T> = rememberLoader(title, linked.schoolReady, load = load)
    Page(title, subtitle = linked.source.label, onBack = navigator::back, refreshing = loader.refreshing, onRefresh = loader::refresh, busy = loader.updating) { padding ->
        PageColumn(padding, spacing = 12.dp) {
            SchoolReauthNotice()
            val data = loader.data
            val error = loader.error
            when {
                data != null -> content(data)
                error != null -> SchoolErrorBox(error, loader::reload)
                else -> SkeletonList(rows = 6)
            }
        }
    }
}

@Composable
fun DocumentsScreen() {
    val school = LocalContainer.current.school
    SchoolPage("Documents", "vos documents", { school.documents() }) { documents: SchoolDocuments ->
        val categories = listOf(
            "Factures" to documents.factures,
            "Documents administratifs" to documents.administratifs,
            "Notes" to documents.notes,
            "Vie scolaire" to documents.viescolaire,
            "Documents entreprise" to documents.entreprises,
        ).filter { it.second.isNotEmpty() }
        if (categories.isEmpty()) MessageBox(R.drawable.ic_description, "Aucun document disponible")
        categories.forEach { (title, files) ->
            Column {
                SectionTitle(title)
                ItemGroup(files) { file, place -> FileItem(file, place) }
            }
        }
    }
}

private fun SchoolLifeItem.isA(type: String) = typeElement.contains(type, ignoreCase = true)

@Composable
fun SchoolLifeScreen() {
    val school = LocalContainer.current.school
    SchoolPage("Vie scolaire", "vos absences et sanctions", { school.schoolLife() }) { life: SchoolLife ->
        val delays = life.absencesRetards.filter { it.isA("retard") }
        val absences = life.absencesRetards - delays.toSet()
        val incidents = life.sanctionsEncouragements.filter { it.isA("incident") }
        val sanctions = life.sanctionsEncouragements - incidents.toSet()
        val groups = listOf("Retards" to delays, "Absences" to absences, "Sanctions" to sanctions, "Incidents" to incidents)
        FlowRow(
            Modifier.fillMaxWidth(),
            Arrangement.spacedBy(8.dp),
            Arrangement.spacedBy(8.dp),
            maxItemsInEachRow = 4,
        ) {
            groups.forEach { (label, items) -> Figure(label, items.size, Modifier.weight(1f).widthIn(min = 72.dp)) }
        }
        if (groups.all { it.second.isEmpty() }) MessageBox(R.drawable.ic_celebration, "Rien à signaler cette année")
        groups.filter { it.second.isNotEmpty() }.forEach { (label, items) ->
            Column {
                SectionTitle(label)
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    items.forEachIndexed { index, item -> Appear(index = index) { LifeCard(item) } }
                }
            }
        }
    }
}

@Composable
private fun Figure(label: String, count: Int, modifier: Modifier) = Surface(
    modifier,
    RoundedCornerShape(24.dp),
    MaterialTheme.colorScheme.card,
) {
    Column(Modifier.padding(vertical = 16.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text(count.toString(), style = MaterialTheme.typography.headlineMediumEmphasized, color = MaterialTheme.colorScheme.primary)
        Text(label, style = MaterialTheme.typography.labelMedium, maxLines = 1)
    }
}

@Composable
private fun LifeCard(item: SchoolLifeItem) = Surface(Modifier.fillMaxWidth(), RoundedCornerShape(24.dp), MaterialTheme.colorScheme.card) {
    val colors = MaterialTheme.colorScheme
    Column(Modifier.padding(16.dp), Arrangement.spacedBy(4.dp)) {
        Text(capitalized(item.displayDate), style = MaterialTheme.typography.labelLarge, color = colors.onSurfaceVariant)
        Text(item.libelle.ifBlank { item.typeElement }, style = MaterialTheme.typography.titleMediumEmphasized)
        val details = listOfNotNull(
            item.motif.ifBlank { null }?.let { "Motif : $it" },
            item.aFaire.ifBlank { null }?.let { "À faire : $it" },
            item.commentaire.ifBlank { null },
            item.par.ifBlank { null }?.let { "Par $it" },
        )
        details.forEach { Text(it, style = MaterialTheme.typography.bodyMedium) }
        if (item.isA("absence") || item.isA("retard")) {
            Tag(
                if (item.justifie) "Justifié" else "Non justifié",
                Modifier.padding(top = 4.dp),
                if (item.justifie) colors.secondaryContainer else colors.errorContainer,
                if (item.justifie) colors.onSecondaryContainer else colors.onErrorContainer,
            )
        }
    }
}
