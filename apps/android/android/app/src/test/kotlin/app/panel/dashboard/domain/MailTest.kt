package app.panel.dashboard.domain

import app.panel.dashboard.data.model.MailLabel
import app.panel.dashboard.data.model.Recipient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class MailTest {
    private val inbox = MailLabel(GMAIL_INBOX, "Boite", "inbox")

    @Test
    fun `moving a thread leaves its folder, except sent and archived`() {
        assertEquals(LabelChange(listOf("L1"), listOf(GMAIL_INBOX)), moveChange(inbox, "L1"))
        assertEquals(LabelChange(listOf("L1")), moveChange(MailLabel("SENT", "Envoyes", "sent"), "L1"))
        assertEquals(LabelChange(listOf(GMAIL_INBOX)), moveChange(inbox, GMAIL_INBOX))
        assertEquals(LabelChange(listOf("L1")), moveChange(null, "L1"))
    }

    @Test
    fun `a reply is announced once`() {
        assertEquals("Re: Sortie", replySubject("Sortie"))
        assertEquals("RE : Sortie", replySubject("RE : Sortie"))
        assertEquals("Re:", replySubject(null))
    }

    @Test
    fun `the first address of a header is found`() {
        assertEquals("lucie@example.com", firstAddress("Lucie <lucie@example.com>, b@example.com"))
        assertEquals(null, firstAddress(null))
    }

    @Test
    fun `recipients are searched without accents`() {
        val list = listOf(Recipient("P", 1, "Mme Bernard", "Math\u00e9matiques"), Recipient("P", 2, "M. Fontaine"))
        assertEquals(listOf(list[0]), filterRecipients(list, " mathem"))
        assertEquals(list, filterRecipients(list, ""))
    }

    @Test
    fun `initials skip the title`() {
        assertEquals("F", initials("M. Fontaine"))
        assertEquals("LD", initials("Lucie Dupre"))
        assertEquals("", initials("42"))
    }

    @Test
    fun `only mails with a layout keep it`() {
        assertTrue(isPlainMail("<p>Bonjour <strong>Alex</strong>, <a href=\"https://x.test\">lien</a></p>"))
        assertFalse(isPlainMail("<table><tr><td>Promo</td></tr></table>"))
        assertFalse(isPlainMail("<p style=\"margin:0\">Bonjour</p>"))
    }
}
