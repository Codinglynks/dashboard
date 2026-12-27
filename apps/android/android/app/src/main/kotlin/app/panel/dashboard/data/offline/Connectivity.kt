package app.panel.dashboard.data.offline

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow

data class OfflineState(val offline: Boolean = false, val savedAt: Long? = null)

/** Panel est-il joignable ? L'état suit les réponses du serveur ; Android signale seulement le retour d'un réseau. */
class Connectivity(context: Context) {
    private val manager = context.getSystemService(ConnectivityManager::class.java)
    private val current = MutableStateFlow(OfflineState())
    val state = current.asStateFlow()

    private val returns = MutableSharedFlow<Unit>(extraBufferCapacity = 1)
    val networkReturned = returns.asSharedFlow()

    init {
        manager?.registerDefaultNetworkCallback(
            object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) {
                    returns.tryEmit(Unit)
                }

                override fun onLost(network: Network) = report(offline = true)
            },
        )
    }

    fun hasNetwork(): Boolean = manager?.getNetworkCapabilities(manager.activeNetwork)
        ?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true

    fun report(offline: Boolean, savedAt: Long? = null) {
        val previous = current.value
        current.value = if (offline) OfflineState(true, savedAt ?: previous.savedAt) else OfflineState()
    }
}
