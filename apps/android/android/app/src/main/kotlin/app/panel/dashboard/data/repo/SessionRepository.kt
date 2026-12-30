package app.panel.dashboard.data.repo

import app.panel.dashboard.data.Preferences
import app.panel.dashboard.data.api.AccessRefusal
import app.panel.dashboard.data.api.ApiException
import app.panel.dashboard.data.api.PanelApi
import app.panel.dashboard.data.api.PanelCookies
import app.panel.dashboard.data.api.isOffline
import app.panel.dashboard.data.model.AuthConfig
import app.panel.dashboard.data.model.Ok
import app.panel.dashboard.data.model.SessionInfo
import app.panel.dashboard.data.model.SessionUser
import app.panel.dashboard.data.offline.Outbox
import app.panel.dashboard.data.offline.ResponseCache
import app.panel.dashboard.push.PushDevice
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

sealed interface SessionState {
    data object Loading : SessionState

    /** Panel injoignable au premier lancement : ni session ni copie enregistrée. */
    data class Unreachable(val message: String) : SessionState
    data object SignedOut : SessionState
    data class SignedIn(val user: SessionUser) : SessionState
}

class SessionRepository(
    private val api: PanelApi,
    private val cache: ResponseCache,
    private val cookies: PanelCookies,
    private val outbox: Outbox,
    private val preferences: Preferences,
    private val push: PushDevice,
    scope: CoroutineScope,
) {
    private val current = MutableStateFlow<SessionState>(SessionState.Loading)
    val state = current.asStateFlow()

    val user get() = (current.value as? SessionState.SignedIn)?.user

    init {
        // Panel Admin se reverrouille de lui-même à la fin du délai ; l'API refuse de toute façon ensuite.
        scope.launch {
            state.map { (it as? SessionState.SignedIn)?.user?.adminUnlockSeconds ?: 0 }.distinctUntilChanged().collectLatest { left ->
                if (left > 0) {
                    delay(left.seconds)
                    updateUser { it.copy(adminUnlockSeconds = 0) }
                }
            }
        }
        scope.launch {
            api.accessRefusals.collect { refusal ->
                when (refusal) {
                    AccessRefusal.PRIVACY -> updateUser { it.copy(privacyAccepted = false) }
                    AccessRefusal.TOTP_SETUP -> updateUser { it.copy(totpSetupRequired = true) }
                    AccessRefusal.ADMIN_LOCKED -> updateUser { it.copy(adminUnlockSeconds = 0) }
                    // Déconnecté ailleurs, ou session expirée : les données de l'appareil sont effacées.
                    AccessRefusal.SIGNED_OUT -> if (user != null) {
                        forget()
                        current.value = SessionState.SignedOut
                    }
                }
            }
        }
    }

    suspend fun refresh() {
        val session = try {
            api.read<SessionInfo>(PATH)
        } catch (error: ApiException) {
            if (current.value is SessionState.SignedIn) return
            current.value = SessionState.Unreachable(error.message)
            return
        }
        // Jeton d'une copie enregistrée : peut-être périmé, il sera redemandé.
        api.setCsrf(session.value.csrfToken.takeUnless { session.saved })
        val user = session.value.user?.takeIf { session.value.authenticated }
            // Copie enregistrée : le délai qu'elle donne est passé. Appareil de confiance : il est redemandé à chaque ouverture.
            ?.let { if (session.saved || it.adminUnlockedByDevice) it.copy(adminUnlockSeconds = 0) else it }
        val previous = preferences.lastUser
        if (previous != null && previous != user?.id) forget()
        if (user != null) preferences.lastUser = user.id
        outbox.setUser(user?.id)
        current.value = user?.let(SessionState::SignedIn) ?: SessionState.SignedOut
    }

    fun updateUser(change: (SessionUser) -> SessionUser) = current.update { state ->
        if (state is SessionState.SignedIn) SessionState.SignedIn(change(state.user)) else state
    }

    suspend fun config(): AuthConfig = api.get("/api/auth/config")

    /** Hors ligne, les données de l'appareil sont tout de même effacées. */
    suspend fun logout() {
        try {
            api.post<Ok>("/api/auth/logout")
        } catch (error: ApiException) {
            if (!error.isOffline) throw error
        }
        forget()
        current.value = SessionState.SignedOut
    }

    private suspend fun forget() {
        api.setCsrf(null)
        cache.clear()
        cookies.clear()
        outbox.setUser(null)
        preferences.lastUser = null
        push.release()
    }

    private companion object {
        const val PATH = "/api/auth/session"
    }
}
