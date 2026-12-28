package app.panel.dashboard.domain

import java.time.LocalDate

/* Ce qui est préchargé pour le hors-ligne, porté de panel/offline/warmupPlan.ts. */

const val WARMUP_INTERVAL_MS = 30 * 60_000L
private const val MAX_HOMEWORK_DAYS = 24

/** Lundis de la semaine précédente, de la courante et des trois suivantes. */
fun warmupWeeks(today: LocalDate): List<LocalDate> = (-1L..3L).map { mondayOf(today).plusWeeks(it) }

/** Jours qui ont des devoirs à venir, puis ceux de la semaine en cours. */
fun warmupHomeworkDays(today: LocalDate, upcoming: Collection<LocalDate>): List<LocalDate> =
    (upcoming.sorted() + (0L..5L).map { mondayOf(today).plusDays(it) }).distinct().take(MAX_HOMEWORK_DAYS)

fun warmupDue(last: Long?, now: Long) = last == null || now < last || now - last >= WARMUP_INTERVAL_MS
