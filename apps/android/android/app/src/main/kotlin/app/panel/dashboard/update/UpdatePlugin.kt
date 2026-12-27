package app.panel.dashboard.update

import android.content.Intent
import app.panel.dashboard.BuildConfig
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.util.concurrent.TimeUnit

/** Pop-up et menu de Panel : la page lit l'état et ouvre l'écran de mise à jour, qui fait tout le reste. */
@CapacitorPlugin(name = "PanelUpdate")
class UpdatePlugin : Plugin() {
    private val engine by lazy { UpdateEngine.get(context) }
    private val listener = { notifyListeners("state", state()) }

    override fun load() {
        engine.listeners += listener
        val recent = System.currentTimeMillis() - engine.state().lastCheck < TimeUnit.HOURS.toMillis(1)
        if (!BuildConfig.DEBUG && !recent) UpdateWorker.onLaunch(context)
    }

    override fun handleOnDestroy() {
        engine.listeners -= listener
    }

    @PluginMethod
    fun getState(call: PluginCall) = call.resolve(state())

    /** `start` : l'utilisateur a déjà choisi « Mettre à jour », l'écran passe à l'étape suivante. */
    @PluginMethod
    fun openScreen(call: PluginCall) {
        val intent = Intent(context, UpdateActivity::class.java)
            .putExtra(UpdateActivity.EXTRA_START, call.getBoolean("start") ?: false)
        activity.startActivity(intent)
        call.resolve()
    }

    private fun state(): JSObject {
        val state = engine.state()
        return JSObject()
            .put("status", state.status.name.lowercase())
            .put("installed", state.installed)
            .put("candidate", state.candidate?.toJson())
    }
}
