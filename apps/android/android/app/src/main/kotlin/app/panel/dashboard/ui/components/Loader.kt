package app.panel.dashboard.ui.components

import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import app.panel.dashboard.AppContainer
import app.panel.dashboard.data.api.ApiException
import app.panel.dashboard.data.api.userMessage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

val LocalContainer = staticCompositionLocalOf<AppContainer> { error("AppContainer absent") }

/** Message bref en bas de l'écran. */
val LocalNotify = compositionLocalOf<(String) -> Unit> { {} }

/** Lecture affichée par un écran : donnée, erreur, chargement et nouvel essai. */
@Stable
class Loader<T>(private val scope: CoroutineScope, private val load: suspend () -> T) {
    var data by mutableStateOf<T?>(null)
    var error by mutableStateOf<ApiException?>(null)
        private set
    var loading by mutableStateOf(true)
        private set

    /** Rechargement demandé en tirant la page. */
    var refreshing by mutableStateOf(false)
        private set

    /** Nouvelle lecture alors qu'une donnée est déjà affichée. */
    val updating get() = loading && data != null && !refreshing
    private var job: Job? = null

    init {
        reload()
    }

    fun reload() {
        job?.cancel()
        job = scope.launch { run() }
    }

    fun refresh() {
        refreshing = true
        job?.cancel()
        job = scope.launch {
            try {
                run()
            } finally {
                refreshing = false
            }
        }
    }

    private suspend fun run() {
        loading = true
        try {
            data = load()
            error = null
        } catch (failure: ApiException) {
            error = failure
        } finally {
            loading = false
        }
    }
}

private class LoaderModel<T>(connection: AppContainer, load: suspend () -> T) : ViewModel() {
    val loader = Loader(viewModelScope, load)

    init {
        // Retour de la connexion : ce qui manquait est relu.
        viewModelScope.launch {
            connection.connectivity.networkReturned.collect { if (loader.error != null) loader.reload() }
        }
    }
}

/** Lecture gardée tant que l'écran est dans la pile ; [keys] la distingue (période, élève…). */
@Composable
fun <T> rememberLoader(vararg keys: Any?, load: suspend () -> T): Loader<T> {
    val container = LocalContainer.current
    return viewModel(key = "loader:" + keys.joinToString("|")) { LoaderModel(container, load) }.loader
}

/** Action lancée par un bouton : occupée, puis réussie ou refusée avec son message. */
@Stable
class Action(private val scope: CoroutineScope) {
    var busy by mutableStateOf(false)
        private set
    var error by mutableStateOf<String?>(null)

    fun run(block: suspend () -> Unit) {
        if (busy) return
        busy = true
        error = null
        scope.launch {
            try {
                block()
            } catch (failure: ApiException) {
                error = failure.userMessage()
            } finally {
                busy = false
            }
        }
    }
}

@Composable
fun rememberAction(): Action {
    val scope = rememberCoroutineScope()
    return remember(scope) { Action(scope) }
}

/** Action sans formulaire : la barre d'activité la montre, et son erreur s'affiche en bas de l'écran. */
@Composable
fun rememberQuickAction(): (suspend () -> Unit) -> Unit {
    val scope = LocalContainer.current.scope
    val notify = LocalNotify.current
    val pending = LocalPendingActions.current
    return remember(scope, notify, pending) {
        { block ->
            scope.launch {
                try {
                    pending.track(block)
                } catch (failure: ApiException) {
                    notify(failure.userMessage())
                }
            }
        }
    }
}
