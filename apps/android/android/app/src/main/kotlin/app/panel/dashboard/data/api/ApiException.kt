package app.panel.dashboard.data.api

/** Refus ou absence de réponse de Panel. `status` vaut 0 si la requête n'a pas pu partir. */
class ApiException(
    val status: Int,
    val code: String,
    override val message: String,
    val issues: List<String> = emptyList(),
) : Exception(message) {
    val isOffline get() = status == 0 && code == NETWORK

    /** L'action peut être renvoyée telle quelle plus tard : pas de connexion, ou limite de requêtes atteinte. */
    val canRetryLater get() = isOffline || status == 429

    /** Jeton École Directe ou Pronote expiré : il faut se reconnecter à l'école. */
    val isSchoolReauth get() = status == 409 && code == "reauth_required"

    val isSchoolNotLinked get() = status == 404 && (code == "ed_not_linked" || code == "pronote_not_linked")

    companion object {
        const val NETWORK = "network"
    }
}

fun Throwable.userMessage(): String = when (this) {
    is ApiException -> issues.takeIf { it.isNotEmpty() }?.joinToString(" · ") ?: message
    else -> "Une erreur est survenue"
}

val Throwable.isOffline get() = this is ApiException && isOffline
