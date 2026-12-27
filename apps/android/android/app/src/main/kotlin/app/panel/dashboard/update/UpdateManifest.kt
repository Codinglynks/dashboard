package app.panel.dashboard.update

import org.json.JSONException
import org.json.JSONObject

enum class Channel(val path: String) {
    RELEASE("release"),
    NIGHTLY("nightly"),
}

/** Manifeste d'un canal, servi par `/api/app/android/<canal>` (schéma : packages/shared/src/android.ts). */
data class UpdateManifest(
    val channel: Channel,
    val versionName: String,
    val versionCode: Long,
    val size: Long,
    val sha256: String,
    val notes: String,
    val publishedAt: String,
) {
    val apkPath: String get() = "/api/app/android/${channel.path}/$versionCode.apk"

    fun toJson(): JSONObject = JSONObject()
        .put("channel", channel.path)
        .put("versionName", versionName)
        .put("versionCode", versionCode)
        .put("size", size)
        .put("sha256", sha256)
        .put("notes", notes)
        .put("publishedAt", publishedAt)

    companion object {
        const val MAX_SIZE = 100L * 1024 * 1024
        private val VERSION_NAME = Regex("""^\d+\.\d+\.\d+(-nightly\.[0-9a-f]{7,40})?$""")
        private val SHA256 = Regex("^[0-9a-f]{64}$")

        /** Null si le manifeste est illisible, incomplet ou d'un autre canal : il n'est alors jamais utilisé. */
        fun parse(json: String, expected: Channel? = null): UpdateManifest? = try {
            val source = JSONObject(json)
            val path = source.getString("channel")
            Channel.entries.firstOrNull { it.path == path }?.let { channel ->
                UpdateManifest(
                    channel = channel,
                    versionName = source.getString("versionName"),
                    versionCode = source.getLong("versionCode"),
                    size = source.getLong("size"),
                    sha256 = source.getString("sha256"),
                    notes = source.getString("notes"),
                    publishedAt = source.getString("publishedAt"),
                ).takeIf { it.isValid() && (expected == null || expected == channel) }
            }
        } catch (_: JSONException) {
            null
        }
    }

    private fun isValid() = VERSION_NAME.matches(versionName) &&
        versionCode > 0 &&
        size in 1..MAX_SIZE &&
        SHA256.matches(sha256)
}
