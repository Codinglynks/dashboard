package app.panel.dashboard.domain

import java.text.Normalizer
import java.util.Base64
import java.util.Locale

/* Contenus HTML de l'école (devoirs, messages), encodés en base64. */

fun decodeSchoolHtml(content: String): String {
    if (content.isBlank()) return ""
    val html = try {
        Base64.getMimeDecoder().decode(content).toString(Charsets.UTF_8)
    } catch (_: IllegalArgumentException) {
        content
    }
    // École Directe échappe une fois de trop, comme le corrige Ecole Directe Plus.
    return unescapeOnce(html).replace(HIDDEN, "")
}

private val HIDDEN = Regex("(?is)<(script|style|head|title)\\b.*?</\\1\\s*>|<!--.*?-->")

private fun unescapeOnce(text: String) = text.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"")
    .replace("&#39;", "'").replace("&amp;", "&")

/** Matière sans accent ni ponctuation, pour comparer un cours et un devoir (sorters.js d'Ecole Directe Plus). */
fun normalizedSubject(value: String): String = Normalizer.normalize(value, Normalizer.Form.NFD)
    .filter { it in 'a'..'z' || it in 'A'..'Z' || it in '0'..'9' }
    .uppercase(Locale.ROOT)

fun sameCourse(homeworkCode: String, homeworkSubject: String, courseCode: String, courseSubject: String): Boolean {
    val code = normalizedSubject(homeworkCode)
    if (code.isNotEmpty() && code == normalizedSubject(courseCode)) return true
    val a = normalizedSubject(homeworkSubject)
    val b = normalizedSubject(courseSubject)
    if (a.isEmpty() || b.isEmpty()) return false
    return a == b || (minOf(a.length, b.length) >= 5 && (a.startsWith(b) || b.startsWith(a)))
}

/** « MATHEMATIQUES » → « Mathematiques » : les matières arrivent en capitales, lourdes à lire en liste. */
fun subjectTitle(value: String): String {
    val text = value.trim()
    if (text != text.uppercase(Locale.FRENCH) || text.length <= 4) return text
    return text.lowercase(Locale.FRENCH).split(' ').joinToString(" ") { word ->
        if (word.length <= 2) word else word.split('-').joinToString("-", transform = ::capitalized)
    }.let(::capitalized)
}
