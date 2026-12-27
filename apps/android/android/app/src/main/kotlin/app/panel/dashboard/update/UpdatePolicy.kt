package app.panel.dashboard.update

/** Choix du canal et comparaison des versions. `versionCode` est commun aux deux canaux et augmente toujours. */
object UpdatePolicy {
    /** Nightly activées : la plus récente des deux canaux. Désactivées : les releases seulement. */
    fun channels(nightly: Boolean): List<Channel> =
        if (nightly) listOf(Channel.RELEASE, Channel.NIGHTLY) else listOf(Channel.RELEASE)

    /** Mise à jour à installer, ou null. Jamais une version égale ou plus ancienne : Android la refuserait. */
    fun choose(manifests: List<UpdateManifest>, installed: Long, nightly: Boolean): UpdateManifest? =
        manifests
            .filter { it.channel in channels(nightly) && it.versionCode > installed }
            .maxByOrNull { it.versionCode }

    /** Version exigée par Panel (Admin), au format X.Y.Z. Une nightly 1.2.0+abcdef0 compte comme la 1.2.0. */
    fun isOutdated(installedName: String, minimum: String?): Boolean {
        val required = parts(minimum ?: return false) ?: return false
        val installed = parts(installedName) ?: return false
        val difference = installed.zip(required).firstOrNull { (a, b) -> a != b } ?: return false
        return difference.first < difference.second
    }

    private fun parts(version: String): List<Int>? =
        VERSION.find(version)?.groupValues?.drop(1)?.map(String::toInt)

    private val VERSION = Regex("""^(\d{1,6})\.(\d{1,6})\.(\d{1,6})(?!\d)""")

    /** Une nightly porte la dernière release et son commit : 1.2.0+abcdef0. */
    fun isNightly(versionName: String): Boolean = '+' in versionName

    /** Nightly installée puis option désactivée : l'application attend une release plus récente. */
    fun waitsForRelease(installedName: String, nightly: Boolean): Boolean = !nightly && isNightly(installedName)
}
