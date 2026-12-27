package app.panel.dashboard

import org.junit.Assert.assertEquals
import org.junit.Test

class FileNamesTest {
    @Test
    fun `garde un nom normal`() {
        assertEquals("Contrôle n° 3.pdf", FileNames.clean("Contrôle n° 3.pdf"))
    }

    @Test
    fun `retire les chemins et les caractères refusés`() {
        assertEquals("_.._etc_passwd", FileNames.clean("/../etc/passwd"))
        assertEquals("a_b_c.txt", FileNames.clean("a\\b\u0000c.txt"))
        assertEquals("htaccess", FileNames.clean("..htaccess"))
        assertEquals("fichier", FileNames.clean("  "))
    }

    @Test
    fun `raccourcit un nom trop long sans perdre l'extension`() {
        val name = FileNames.clean("a".repeat(300) + ".pdf")
        assertEquals(120, name.length)
        assertEquals("pdf", name.substringAfterLast('.'))
    }

    @Test
    fun `n'accepte qu'un type MIME bien formé`() {
        assertEquals("text/calendar", FileNames.cleanType("text/calendar;charset=utf-8"))
        assertEquals("application/octet-stream", FileNames.cleanType("n'importe quoi"))
        assertEquals("application/octet-stream", FileNames.cleanType(""))
    }
}
