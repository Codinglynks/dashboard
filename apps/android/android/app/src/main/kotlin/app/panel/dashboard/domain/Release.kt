package app.panel.dashboard.domain

private val VERSION = Regex("""^(\d+)\.(\d+)\.(\d+)(-)?""")

/** La version installée contient-elle cette release ? Ses notes ne s'affichent qu'une fois installée. */
fun includesRelease(installed: String, release: String): Boolean {
    val current = VERSION.find(installed)?.groupValues ?: return false
    val target = VERSION.find(release)?.groupValues ?: return false
    for (part in 1..3) {
        val difference = current[part].toInt() - target[part].toInt()
        if (difference != 0) return difference > 0
    }
    // 1.2.1-nightly.<commit> précède la release 1.2.1 ; 1.2.0+<commit> suit la 1.2.0.
    return current[4].isEmpty() || target[4].isNotEmpty()
}
