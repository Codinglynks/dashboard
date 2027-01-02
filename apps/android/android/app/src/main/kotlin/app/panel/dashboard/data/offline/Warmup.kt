package app.panel.dashboard.data.offline

import app.panel.dashboard.AppContainer
import app.panel.dashboard.data.api.ApiException
import app.panel.dashboard.domain.WARMUP_INTERVAL_MS
import app.panel.dashboard.domain.mondayOf
import app.panel.dashboard.domain.warmupDue
import app.panel.dashboard.domain.warmupHomeworkDays
import app.panel.dashboard.domain.warmupWeeks
import java.time.LocalDate
import kotlinx.coroutines.delay
import kotlinx.serialization.json.JsonElement

private const val START_DELAY_MS = 8_000L
private const val STEP_DELAY_MS = 250L

/** Après une lecture de l'établissement : laisse de la place aux pages ouvertes sous la limite par compte. */
private const val SCHOOL_DELAY_MS = 3_000L

/**
 * Précharge ce qui s'ouvre hors ligne, porté de panel/offline/warmup.ts : une lecture à la fois, sans gêner la page affichée.
 * Chaque réponse est enregistrée par le client de l'API ; une page indisponible n'arrête pas les suivantes.
 */
suspend fun AppContainer.warmUp(user: String) {
    delay(START_DELAY_MS)
    while (true) {
        val now = System.currentTimeMillis()
        if (warmupDue(preferences.lastWarmup(user), now) && !connectivity.state.value.offline) {
            preferences.setLastWarmup(user, now)
            warmUpOnce()
        }
        delay(WARMUP_INTERVAL_MS)
    }
}

private suspend fun AppContainer.step(load: suspend () -> Unit): Boolean {
    if (connectivity.state.value.offline) return false
    try {
        load()
    } catch (error: ApiException) {
        if (error.isOffline) return false
    }
    delay(STEP_DELAY_MS)
    return true
}

private fun MutableList<suspend () -> Unit>.addSchool(load: suspend () -> Unit) {
    add {
        try {
            load()
        } finally {
            delay(SCHOOL_DELAY_MS)
        }
    }
}

private suspend fun AppContainer.warmUpOnce() {
    val today = LocalDate.now(planner.state.value.zone)
    val linked = integrations.value
    fun read(path: String): suspend () -> Unit = { api.read<JsonElement>(path) }

    val steps = buildList<suspend () -> Unit> {
        listOf("/api/settings", "/api/dashboard/today", "/api/tasks", "/api/account").forEach { add(read(it)) }
        warmupWeeks(today).forEach { add(read("/api/dashboard/week?start=$it")) }
        if (linked.google.hasGmail && !linked.google.needsReauth) add(read("/api/gmail/threads?label=INBOX"))
        if (linked.schoolReady) {
            addSchool { school.grades() }
            linked.school.selectedStudentId?.let { student -> add { school.goals(student) } }
            addSchool { school.schoolLife() }
            addSchool { school.documents() }
            addSchool { school.messages("received") }
            addSchool { school.messages("sent") }
            // En dernier : les créneaux libres, juste après, les trouvent encore récents dans le cache du serveur.
            warmupWeeks(today).forEach { monday -> addSchool { school.courses(monday, monday.plusDays(6)) } }
        }
        warmupWeeks(today).forEach { add(read("/api/dashboard/week/travel?start=$it")) }
        add(read("/api/dashboard/today/slots"))
        // Aucun créneau dans le passé.
        warmupWeeks(today).filter { it >= mondayOf(today) }.forEach { add(read("/api/dashboard/week/slots?start=$it")) }
        if (linked.schoolReady) {
            val upcoming = planner.state.value.homework.keys.filter { it >= today }
            warmupHomeworkDays(today, upcoming).forEach { day -> addSchool { planner.loadDay(day) } }
        }
    }
    for (load in steps) if (!step(load)) return
}
