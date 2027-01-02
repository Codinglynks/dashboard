package app.panel.dashboard.data.offline

import kotlin.time.Duration.Companion.seconds

/** Règles du service worker du site (`apps/web/sw/policy.ts`), à garder identiques. */
object OfflinePolicy {
    /** Délai au-delà duquel une lecture est servie depuis la copie enregistrée. */
    val TIMEOUT = 10.seconds

    private val NEVER_STORED = listOf(
        "^/api/auth/csrf$",
        "^/api/app/release$",
        // Corps des mails, pièces jointes et images : lus à la demande, jamais gardés sur l'appareil.
        "^/api/gmail/(threads|messages)/.",
        "^/api/gmail/image$",
        "^/api/(ecoledirecte|pronote)/files/",
        "^/api/ai(/|$)",
        "^/api/revision/availability$",
        "^/api/push$",
        // Un appareil retiré ne doit pas réapparaître depuis une copie.
        "^/api/account/trusted-devices$",
        "^/api/admin/",
        "^/api/auth/invitation/",
        // Photo de profil : lue comme une image, pas comme une donnée.
        "^/api/account/avatar$",
    ).map(::Regex)

    fun isStorable(path: String): Boolean {
        val bare = path.substringBefore('?')
        return NEVER_STORED.none { it.containsMatchIn(bare) }
    }

    /** Pas de réseau, serveur en panne ou limite de requêtes atteinte : la copie enregistrée est préférable. */
    fun shouldFallBack(status: Int) = status == 0 || status == 429 || status >= 500
}
