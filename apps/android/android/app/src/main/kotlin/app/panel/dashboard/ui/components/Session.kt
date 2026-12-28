package app.panel.dashboard.ui.components

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.RememberObserver
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.lifecycle.ViewModelStore
import androidx.lifecycle.ViewModelStoreOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner
import app.panel.dashboard.data.model.SessionUser
import app.panel.dashboard.data.repo.Integrations
import app.panel.dashboard.data.repo.LoadedGrades
import app.panel.dashboard.data.repo.PlannerState

/** Compte connecté et comptes reliés, disponibles dans toutes les pages. */
val LocalUser = staticCompositionLocalOf<SessionUser> { error("SessionUser absent") }
val LocalIntegrations = staticCompositionLocalOf { Integrations() }

/** Notes : lues une fois pour l'accueil et la page Notes. */
val LocalGrades = staticCompositionLocalOf<Loader<LoadedGrades>?> { null }

@Composable
fun plannerState(): PlannerState = LocalContainer.current.planner.state.collectAsStateWithLifecycle().value

private class SessionStore : ViewModelStoreOwner, RememberObserver {
    override val viewModelStore = ViewModelStore()
    override fun onRemembered() = Unit
    override fun onForgotten() = viewModelStore.clear()
    override fun onAbandoned() = viewModelStore.clear()
}

/** Tout ce que les pages ont lu est oublié quand le compte ou l'élève change. */
@Composable
fun SessionScope(content: @Composable () -> Unit) =
    CompositionLocalProvider(LocalViewModelStoreOwner provides remember { SessionStore() }, content = content)
