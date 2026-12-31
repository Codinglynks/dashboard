package app.panel.dashboard

import android.content.Context
import app.panel.dashboard.data.Preferences
import app.panel.dashboard.data.api.KeylessAi
import app.panel.dashboard.data.api.PanelApi
import app.panel.dashboard.data.api.PanelCookies
import app.panel.dashboard.data.offline.Connectivity
import app.panel.dashboard.data.offline.Outbox
import app.panel.dashboard.data.offline.ResponseCache
import app.panel.dashboard.data.repo.IntegrationsRepository
import app.panel.dashboard.data.repo.KeylessRepository
import app.panel.dashboard.data.repo.PlannerRepository
import app.panel.dashboard.data.repo.SchoolRepository
import app.panel.dashboard.data.repo.SessionRepository
import app.panel.dashboard.push.PushDevice
import java.io.File
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import okhttp3.Interceptor
import okhttp3.OkHttpClient

/** Objets partagés par toute l'application, créés à la main. Les tests fournissent leur propre [interceptor]. */
class AppContainer(
    val context: Context,
    val origin: String = BuildConfig.PANEL_ORIGIN,
    interceptor: Interceptor? = null,
) {
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    val preferences = Preferences(context)
    val connectivity = Connectivity(context)
    private val cookies = PanelCookies(context, origin)
    private val cache = ResponseCache(File(context.filesDir, "responses"))
    private val http = OkHttpClient.Builder()
        .cookieJar(cookies)
        .connectTimeout(15, TimeUnit.SECONDS)
        // Les réponses de l'IA reliée peuvent prendre du temps.
        .readTimeout(90, TimeUnit.SECONDS)
        .followRedirects(false)
        .apply { interceptor?.let(::addInterceptor) }
        .build()

    val api = PanelApi(origin, http, cache, connectivity, CoroutineScope(SupervisorJob() + Dispatchers.Default))
    val outbox = Outbox(context)
    val push = PushDevice(context, api)
    val files = FileSaver(context)
    val session = SessionRepository(api, cache, cookies, outbox, preferences, push, scope)
    val integrations = IntegrationsRepository(api, preferences)
    val school = SchoolRepository(api, integrations)
    val keyless = KeylessRepository(api, KeylessAi(http), scope)
    val planner = PlannerRepository(api, school, integrations, outbox, connectivity, scope)
}
