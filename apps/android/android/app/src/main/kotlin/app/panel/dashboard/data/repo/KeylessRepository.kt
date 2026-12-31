package app.panel.dashboard.data.repo

import app.panel.dashboard.data.api.ApiException
import app.panel.dashboard.data.api.KeylessAi
import app.panel.dashboard.data.api.PanelApi
import app.panel.dashboard.data.model.KeylessMails
import app.panel.dashboard.data.model.Mailbox
import app.panel.dashboard.domain.keylessObjectives
import app.panel.dashboard.domain.readKeylessObjectives
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.async
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** Ce que l'application demande elle-même à l'IA sans clé : mails à répondre, objectifs de révision. */
class KeylessRepository(private val api: PanelApi, private val ai: KeylessAi, private val scope: CoroutineScope) {
    /**
     * Analyse les mails suivants : l'API prépare les requêtes et vérifie les réponses par groupes, pour être appelée le
     * moins possible. `null` s'il n'y en a plus.
     */
    suspend fun analyzeNext(): Mailbox? {
        ai.turn()
        // Une fois les mails réservés, leur analyse se termine même si la page est quittée.
        return scope.async {
            val mails = api.post<KeylessMails>("/api/gmail/replies/keyless").mails
            if (mails.isEmpty()) return@async null
            var error: String? = null
            val answers = buildJsonArray {
                for ((index, mail) in mails.withIndex()) {
                    if (index > 0) ai.turn()
                    val answer = try {
                        ai.ask(mail.messages)
                    } catch (failure: ApiException) {
                        if (failure.code != KeylessAi.BAD_OUTPUT) {
                            error = if (failure.code == KeylessAi.QUOTA) "quota" else "unavailable"
                            break
                        }
                        // Réponse illisible : l'API garde les règles pour ce mail.
                        null
                    }
                    addJsonObject {
                        put("id", mail.id)
                        answer?.let { put("answer", it) }
                    }
                }
            }
            val body = buildJsonObject {
                put("answers", answers)
                error?.let { put("error", it) }
            }
            api.post<Mailbox>("/api/gmail/replies/keyless/answers", body)
        }.await()
    }

    /** Un objectif par séance, dans le même ordre. [sessions] : jours restants, minutes. */
    suspend fun objectives(subject: String, statement: String, sessions: List<Pair<Int, Int>>): List<String?> {
        ai.turn()
        return readKeylessObjectives(ai.ask(keylessObjectives(subject, statement, sessions)), sessions.size)
            ?: throw KeylessAi.badOutput()
    }
}
