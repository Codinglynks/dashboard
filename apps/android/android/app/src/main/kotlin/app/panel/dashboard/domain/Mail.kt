package app.panel.dashboard.domain

import app.panel.dashboard.data.model.MailLabel
import app.panel.dashboard.data.model.Recipient
import java.text.Normalizer
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/* Règles de edp/gmail-adapter.ts et edp/recipients.ts. */

const val GMAIL_INBOX = "INBOX"
const val GMAIL_TRASH = "TRASH"
const val GMAIL_UNREAD = "UNREAD"

/** Libellés à ajouter et à retirer pour ranger une conversation. */
data class LabelChange(val add: List<String> = emptyList(), val remove: List<String> = emptyList())

/** Rien à retirer d'« Archivés » (absence de libellé) ni de « Envoyés » (géré par Gmail). */
fun moveChange(from: MailLabel?, to: String) = LabelChange(
    listOf(to),
    if (from != null && from.kind in setOf("inbox", "trash", "user") && from.id != to) listOf(from.id) else emptyList(),
)

fun replySubject(subject: String?): String =
    if (Regex("^\\s*re\\s*:", RegexOption.IGNORE_CASE).containsMatchIn(subject.orEmpty())) subject!! else "Re: ${subject.orEmpty()}".trim()

/** Première adresse d'un en-tête `To`. */
fun firstAddress(to: String?): String? = Regex("[^\\s<>,\"]+@[^\\s<>,\"]+").find(to.orEmpty())?.value

fun filterRecipients(recipients: List<Recipient>, search: String): List<Recipient> {
    val query = searchable(search.trim())
    return recipients.filter { query in searchable("${it.name} ${it.detail.orEmpty()}") }
}

/** Texte sans accent ni majuscule, pour les recherches. */
fun searchable(text: String): String = Normalizer.normalize(text, Normalizer.Form.NFD)
    .replace(Regex("\\p{M}+"), "").lowercase(Locale.ROOT)

/** Initiales affichées à la place d'une photo : « M. Fontaine » → « F », « Lucie Dupré » → « LD ». */
fun initials(name: String): String {
    val words = name.split(' ', '-').map { word -> word.filter(Char::isLetter) }
        .filter { it.isNotEmpty() && it.lowercase(Locale.ROOT) !in setOf("m", "mme", "mlle", "mr") }
    return (listOfNotNull(words.firstOrNull()) + listOfNotNull(words.drop(1).lastOrNull())).joinToString("") { it.take(1).uppercase(Locale.FRENCH) }
}

/** Date courte d'une liste : l'heure aujourd'hui, le jour sinon. */
fun fmtListDate(iso: String, zone: ZoneId): String {
    val date = dayOf(iso, zone)
    return listDate(date, PanelClock.today(zone)) ?: fmtTime(iso, zone)
}

/** Même chose pour les dates « AAAA-MM-JJ HH:MM:SS » de l'école. */
fun fmtSchoolListDate(value: String, zone: ZoneId): String {
    val date = dateOf(value) ?: return ""
    return listDate(date, PanelClock.today(zone)) ?: value.drop(11).take(5)
}

private fun listDate(date: LocalDate, today: LocalDate): String? = when {
    date == today -> null
    date.year == today.year -> DAY_MONTH.format(date)
    else -> DAY_MONTH_YEAR.format(date)
}

private val DAY_MONTH = DateTimeFormatter.ofPattern("d MMM", Locale.FRENCH)
private val DAY_MONTH_YEAR = DateTimeFormatter.ofPattern("d MMM yyyy", Locale.FRENCH)

/** Mail sans mise en page : le texte natif suffit. Les autres gardent la leur, dans une vue verrouillée. */
fun isPlainMail(html: String) = !Regex("<(table|img|font|center|svg|picture)\\b|\\b(style|bgcolor|background|color)\\s*=", RegexOption.IGNORE_CASE)
    .containsMatchIn(html)
