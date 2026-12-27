package app.panel.dashboard.update

sealed interface NoteBlock {
    data class Heading(val text: String) : NoteBlock
    data class Paragraph(val text: String) : NoteBlock
    data class Item(val text: String) : NoteBlock
}

/** Notes d'une release (Markdown), avec les règles des patch notes du site (apps/web/src/panel/releases/notes.ts). */
object ReleaseNotes {
    private val HEADING = Regex("""^\s*#{1,6}\s+(.*)$""")
    private val ITEM = Regex("""^\s*(?:[-*+]|\d+[.)])\s+(.*)$""")
    private val IGNORED = Regex("""^(Full Changelog\s*:.*|[-*_]{3,})$""", RegexOption.IGNORE_CASE)
    private val COMMENT = Regex("""<!--[\s\S]*?-->""")

    /** Texte brut : ni lien, ni image, ni mise en forme, ni auteur ajouté par GitHub. */
    private fun plain(markdown: String) = markdown
        .replace(Regex("""!\[[^\]]*]\([^)]*\)"""), "")
        .replace(Regex("""\[([^\]]*)]\([^)]*\)"""), "$1")
        .replace(Regex(""" by @\S+ in https?://\S+"""), "")
        .replace(Regex("""\*\*|__|`"""), "")
        .replace(Regex("<[^>]+>"), "")
        .trim()

    fun parse(markdown: String, whatsNew: String): List<NoteBlock> {
        val blocks = mutableListOf<NoteBlock>()
        var paragraphOpen = false
        for (line in markdown.replace(COMMENT, "").lines()) {
            val heading = HEADING.find(line)
            val item = ITEM.find(line)
            val text = plain((heading ?: item)?.groupValues?.get(1) ?: line)
            val last = blocks.lastOrNull()
            val ignored = text.isEmpty() || IGNORED.matches(text)
            when {
                ignored -> Unit
                heading != null -> blocks += NoteBlock.Heading(if (text == "What's Changed") whatsNew else text)
                item != null -> blocks += NoteBlock.Item(text)
                paragraphOpen && last is NoteBlock.Paragraph ->
                    blocks[blocks.lastIndex] = NoteBlock.Paragraph("${last.text} $text")
                else -> blocks += NoteBlock.Paragraph(text)
            }
            paragraphOpen = !ignored && heading == null && item == null
        }
        return blocks
    }
}
