package app.panel.dashboard.domain

import java.time.LocalDate

/** Heures affichées par la grille de l'agenda, en minutes depuis minuit. */
class Span(val start: Int, val end: Int)

/** Place d'un bloc quand plusieurs se chevauchent : sa colonne, et le nombre de colonnes de son groupe. */
data class Lane(val index: Int, val count: Int)

/** Blocs d'un même jour rangés côte à côte : chaque groupe qui se chevauche se partage la largeur. */
fun lanes(spans: List<Span>): List<Lane> {
    val result = arrayOfNulls<Lane>(spans.size)
    val group = mutableListOf<Int>()
    val ends = mutableListOf<Int>()
    val columns = IntArray(spans.size)

    fun close() {
        group.forEach { result[it] = Lane(columns[it], ends.size) }
        group.clear()
        ends.clear()
    }
    for (index in spans.indices.sortedWith(compareBy({ spans[it].start }, { -spans[it].end }))) {
        val span = spans[index]
        if (ends.isNotEmpty() && span.start >= ends.max()) close()
        val free = ends.indexOfFirst { it <= span.start }
        if (free >= 0) ends[free] = span.end else ends += span.end
        columns[index] = if (free >= 0) free else ends.lastIndex
        group += index
    }
    close()
    return result.map { it!! }
}

/** Périodes de [days] jours : la semaine commence le lundi, les autres vues aujourd'hui. */
class AgendaPeriods(private val days: Int, today: LocalDate) {
    private val origin = if (days == 7) mondayOf(today) else today

    fun of(page: Int): List<LocalDate> {
        val first = origin.plusDays((page - CENTER).toLong() * days)
        return List(days) { first.plusDays(it.toLong()) }
    }

    fun pageOf(date: LocalDate) = CENTER + Math.floorDiv(daysBetween(origin, date), days)

    companion object {
        const val CENTER = 1000
        const val COUNT = 2 * CENTER + 1
    }
}
