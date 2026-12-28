package app.panel.dashboard.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import app.panel.dashboard.update.NoteBlock
import app.panel.dashboard.update.ReleaseNotes

/** Notes d'une release, lues dans leur Markdown. */
@Composable
fun ReleaseNotesText(markdown: String, whatsNew: String = "Nouveautés") {
    val blocks = remember(markdown, whatsNew) { ReleaseNotes.parse(markdown, whatsNew) }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        blocks.forEach { block ->
            when (block) {
                is NoteBlock.Heading -> Text(
                    block.text,
                    Modifier.padding(top = 8.dp).semantics { heading() },
                    style = MaterialTheme.typography.titleSmall,
                )
                is NoteBlock.Paragraph -> NoteLine(block.text)
                is NoteBlock.Item -> NoteBullet(block.text)
            }
        }
    }
}

@Composable
private fun NoteLine(text: String) =
    Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)

@Composable
fun NoteBullet(text: String) = Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
    NoteLine("•")
    NoteLine(text)
}
