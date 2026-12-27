package app.panel.dashboard.update

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import app.panel.dashboard.BuildConfig
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/**
 * Écran de mise à jour des Paramètres. La page peut demander une recherche ou une installation, mais ne choisit ni
 * l'adresse, ni le fichier, ni la version : tout vient de l'application.
 */
@CapacitorPlugin(
    name = "PanelUpdate",
    permissions = [Permission(alias = "notifications", strings = [Manifest.permission.POST_NOTIFICATIONS])],
)
class UpdatePlugin : Plugin() {
    private val engine by lazy { UpdateEngine.get(context) }

    override fun load() {
        engine.listener = { notifyListeners("state", state()) }
        val recent = System.currentTimeMillis() - engine.state().lastCheck < TimeUnit.HOURS.toMillis(1)
        if (!BuildConfig.DEBUG && !recent) UpdateWorker.onLaunch(context)
    }

    override fun handleOnDestroy() {
        engine.listener = null
    }

    /** Retour des réglages d'Android : les autorisations ont pu changer. */
    override fun handleOnResume() {
        notifyListeners("state", state())
    }

    override fun handleOnNewIntent(intent: Intent) {
        if (!intent.getBooleanExtra(UpdateNotifications.EXTRA_OPEN_UPDATE, false)) return
        // Consommé : l'écran ne se rouvre pas si Android recrée l'activité.
        intent.removeExtra(UpdateNotifications.EXTRA_OPEN_UPDATE)
        notifyListeners("open", JSObject(), true)
    }

    @PluginMethod
    fun getState(call: PluginCall) = call.resolve(state())

    @PluginMethod
    fun check(call: PluginCall) {
        UpdateWorker.onDemand(context)
        call.resolve()
    }

    @PluginMethod
    fun install(call: PluginCall) {
        // Copie de l'APK : hors du fil des plugins.
        thread { engine.install() }
        call.resolve()
    }

    @PluginMethod
    fun setNightly(call: PluginCall) {
        engine.setNightly(call.getBoolean("enabled") ?: false)
        UpdateWorker.onDemand(context)
        call.resolve()
    }

    @PluginMethod
    fun openInstallSettings(call: PluginCall) = openSettings(
        call,
        Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}")),
    )

    @PluginMethod
    fun requestNotifications(call: PluginCall) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            requestPermissionForAlias("notifications", call, "notificationsAnswered")
        } else {
            call.resolve(state())
        }
    }

    @PermissionCallback
    fun notificationsAnswered(call: PluginCall) {
        call.resolve(state())
        notifyListeners("state", state())
    }

    @PluginMethod
    fun openNotificationSettings(call: PluginCall) = openSettings(
        call,
        Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName),
    )

    private fun openSettings(call: PluginCall, intent: Intent) {
        activity.startActivity(intent)
        call.resolve()
    }

    @SuppressLint("InlinedApi")
    private fun notificationState(): String = when {
        UpdateNotifications.allowed(context) -> "granted"
        Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU -> "denied"
        getPermissionState("notifications") == PermissionState.PROMPT ||
            getPermissionState("notifications") == PermissionState.PROMPT_WITH_RATIONALE -> "prompt"
        else -> "denied"
    }

    private fun state(): JSObject {
        val state = engine.state()
        return JSObject()
            .put("status", state.status.name.lowercase())
            .put("installed", state.installed)
            .put("nightly", state.nightly)
            .put("waitsForRelease", state.waitsForRelease)
            .put("candidate", state.candidate?.toJson())
            .put("downloaded", state.downloaded)
            .put("failure", state.failure?.name?.lowercase())
            .put("lastCheck", state.lastCheck)
            .put("canInstall", state.canInstall)
            .put("notifications", notificationState())
    }
}
