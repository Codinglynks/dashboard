package app.panel.dashboard.update

import java.util.GregorianCalendar
import org.junit.Assert.assertEquals
import org.junit.Test

class UpdateTextsTest {
    private fun date(day: Int, hour: Int, minute: Int) = GregorianCalendar(2026, 11, day, hour, minute).time

    @Test
    fun `tailles et dates`() {
        assertEquals("4,3", UpdateTexts.megabytes(4_250_000))
        val now = date(27, 18, 0)
        assertEquals(null to "08:05", UpdateTexts.dayAndHour(date(27, 8, 5), now))
        assertEquals("3 décembre" to "08:05", UpdateTexts.dayAndHour(date(3, 8, 5), now))
    }

    @Test
    fun `notes de version`() {
        val notes = """
            <!-- généré -->
            ## What's Changed
            * **Agenda** plus rapide by @someone in https://github.com/x/y/pull/1
            1. [Notes](https://exemple.fr)

            Première ligne
            suite

            ---
            **Full Changelog**: https://github.com/x/y
        """.trimIndent()
        assertEquals(
            listOf(
                NoteBlock.Heading("Nouveautés"),
                NoteBlock.Item("Agenda plus rapide"),
                NoteBlock.Item("Notes"),
                NoteBlock.Paragraph("Première ligne suite"),
            ),
            ReleaseNotes.parse(notes, "Nouveautés"),
        )
    }
}
