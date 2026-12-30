package app.panel.dashboard.ui.navigation

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.panel.dashboard.AppContainer
import app.panel.dashboard.R
import app.panel.dashboard.data.repo.SessionState
import app.panel.dashboard.ui.admin.AdminCodeDialog
import app.panel.dashboard.ui.auth.LocalDeviceKey
import app.panel.dashboard.ui.auth.LoginScreen
import app.panel.dashboard.ui.auth.PrivacyGate
import app.panel.dashboard.ui.auth.ReauthDialog
import app.panel.dashboard.ui.auth.TotpGate
import app.panel.dashboard.ui.auth.rememberDeviceKey
import app.panel.dashboard.ui.components.Appear
import app.panel.dashboard.ui.components.LoadingBox
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.LocalNotify
import app.panel.dashboard.ui.components.LocalPendingActions
import app.panel.dashboard.ui.components.LocalSnackbar
import app.panel.dashboard.ui.components.LocalUser
import app.panel.dashboard.ui.components.MessageBox
import app.panel.dashboard.ui.components.PendingActions
import app.panel.dashboard.ui.components.SessionScope
import app.panel.dashboard.ui.theme.PanelTheme
import app.panel.dashboard.ui.theme.page
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.launch

/** Page demandée par une alerte, jusqu'à ce qu'elle soit ouverte. */
class PageRequest {
    var url by mutableStateOf<String?>(null)
}

/** Racine : connexion, étapes obligatoires, puis l'application. */
@Composable
fun PanelApp(container: AppContainer, request: PageRequest = remember { PageRequest() }) {
    val display by container.preferences.display.collectAsStateWithLifecycle()
    val session by container.session.state.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }
    val pending = remember { PendingActions() }
    val deviceKey = rememberDeviceKey(container)
    val scope = rememberCoroutineScope()
    val notify = remember(snackbar) {
        { message: String ->
            snackbar.currentSnackbarData?.dismiss()
            scope.launch { snackbar.showSnackbar(message) }
            Unit
        }
    }
    LaunchedEffect(container) { if (container.session.state.value is SessionState.Loading) container.session.refresh() }
    // Déconnexion ou autre compte : rien de l'ancien ne reste en mémoire.
    val userId = (session as? SessionState.SignedIn)?.user?.id
    LaunchedEffect(userId) {
        if (userId == null) {
            container.integrations.reset()
            container.planner.reset()
        }
    }
    PanelTheme(dynamicColor = display.dynamicColor) {
        CompositionLocalProvider(
            LocalContainer provides container,
            LocalSnackbar provides snackbar,
            LocalNotify provides notify,
            LocalPendingActions provides pending,
            LocalDeviceKey provides deviceKey,
            LocalContentColor provides MaterialTheme.colorScheme.onSurface,
        ) {
            Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.page)) {
                when (val state = session) {
                    SessionState.Loading -> LoadingBox(Modifier.align(Alignment.Center))
                    is SessionState.Unreachable -> MessageBox(
                        R.drawable.ic_cloud_off,
                        "Panel est injoignable",
                        Modifier.align(Alignment.Center),
                        state.message,
                        "Réessayer",
                        { scope.launch { container.session.refresh() } },
                    )
                    SessionState.SignedOut -> Appear { SessionScope { LoginScreen() } }
                    is SessionState.SignedIn -> CompositionLocalProvider(LocalUser provides state.user) {
                        key(state.user.id, state.user.privacyAccepted, state.user.totpSetupRequired) {
                            when {
                                !state.user.privacyAccepted -> Appear { SessionScope { PrivacyGate() } }
                                state.user.totpSetupRequired -> Appear { SessionScope { TotpGate() } }
                                else -> SignedInApp(request)
                            }
                        }
                    }
                }
                if (session !is SessionState.SignedIn) {
                    SnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter).safeDrawingPadding())
                }
                Prompt({ container.api.onPasswordRequired = it }) { ReauthDialog(it) }
                Prompt({ ask -> container.api.onAdminCodeRequired = { deviceKey.tryUnlock() || ask() } }) { AdminCodeDialog(it) }
            }
        }
    }
}

/** L'API demande une confirmation (mot de passe, code) avant une action, puis l'action reprend. */
@Composable
private fun Prompt(register: (suspend () -> Boolean) -> Unit, dialog: @Composable (onResult: (Boolean) -> Unit) -> Unit) {
    var request by remember { mutableStateOf<CompletableDeferred<Boolean>?>(null) }
    DisposableEffect(LocalContainer.current) {
        register {
            CompletableDeferred<Boolean>().also {
                request?.complete(false)
                request = it
            }.await()
        }
        onDispose {
            request?.complete(false)
            register { false }
        }
    }
    request?.let { pending ->
        dialog {
            pending.complete(it)
            request = null
        }
    }
}
