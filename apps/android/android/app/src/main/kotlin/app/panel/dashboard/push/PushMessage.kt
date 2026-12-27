package app.panel.dashboard.push

import org.json.JSONException
import org.json.JSONObject

/** Contenu d'une alerte (`PushMessage` de packages/shared/src/push.ts). */
data class PushMessage(val title: String, val body: String, val url: String, val tag: String?) {
    companion object {
        /** Null si le contenu est illisible : rien n'est alors affiché. */
        fun parse(json: String): PushMessage? = try {
            val source = JSONObject(json)
            PushMessage(
                title = source.getString("title"),
                body = source.optString("body"),
                url = source.optString("url", "/"),
                tag = source.optString("tag").ifEmpty { null },
            ).takeIf { it.title.isNotBlank() }
        } catch (_: JSONException) {
            null
        }
    }
}
