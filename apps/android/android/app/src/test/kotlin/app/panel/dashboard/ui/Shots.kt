package app.panel.dashboard.ui

const val PHONE = "w411dp-h891dp"
const val TABLET = "w1280dp-h800dp-land"

/** Écran à capturer : page ouverte, puis éléments touchés. */
class Shot(
    val name: String,
    val page: String? = null,
    val taps: List<String> = emptyList(),
    /** Texte à amener à l'écran avant la capture. */
    val scrollTo: String? = null,
    val screen: String = PHONE,
    val changes: Map<String, String> = emptyMap(),
    val offline: Boolean = false,
    /** Hors ligne dès l'ouverture, sans rien d'enregistré. */
    val unreachable: Boolean = false,
    /** Données de la page encore attendues : silhouettes de chargement. */
    val loading: Boolean = false,
    /** Couleur dominante du fond d'écran ; `null` : palette d'office d'Android. */
    val wallpaper: Long? = null,
    val fontScale: Float = 1f,
    /** Annonces et nouveautés de l'API factice, qui passent sinon devant tous les écrans. */
    val startup: Boolean = false,
) {
    override fun toString() = name
}

private const val SESSION = "GET /api/auth/session"

private fun signedIn(more: String) =
    """{"authenticated":true,"csrfToken":"t","user":{"id":"u-admin","displayName":"Alex Martin","role":"admin",$more}}"""

private fun onboarding(step: String) = mapOf(SESSION to signedIn(""""onboarding":{"status":"pending","step":"$step","skipped":[]}"""))

private val UNLINKED = mapOf(
    "GET /api/ecoledirecte/status" to """{"linked":false}""",
    "GET /api/pronote/status" to """{"linked":false}""",
    "GET /api/google/status" to """{"enabled":true,"gmailEnabled":true,"linked":false,"features":{}}""",
)

private val PRONOTE_ONLY = mapOf(
    "GET /api/auth/config" to """{"googleEnabled":true,"edServerEnabled":false,"pronoteEnabled":true}""",
)

val STARTUP_DEFAULTS = mapOf(
    "GET /api/announcements" to """{"unread":[],"urgent":[]}""",
    "GET /api/app/release" to """{"release":null,"unread":false}""",
)

private fun keylessAi(status: String) =
    mapOf("GET /api/ai" to """{"settings":{"provider":"ovh","model":"Qwen3.8-27B","status":"$status"}}""")

private val ADMIN = mapOf(SESSION to signedIn(""""adminUnlockSeconds":900"""))

val SHOTS = listOf(
    Shot("connexion", changes = mapOf(SESSION to """{"authenticated":false,"csrfToken":"t"}""")),
    Shot("connexion-ed", taps = listOf("École Directe"), changes = mapOf(SESSION to """{"authenticated":false,"csrfToken":"t"}""")),
    Shot("confidentialite", changes = mapOf(SESSION to signedIn(""""privacyAccepted":false"""))),
    Shot(
        "double-authentification",
        changes = mapOf(
            SESSION to signedIn(""""totpSetupRequired":true"""),
            "GET /api/account" to """{"identities":[],"hasPassword":true,"totpEnabled":false}""",
        ),
    ),
    Shot("assistant-bienvenue", changes = onboarding("welcome")),
    Shot("assistant-ecole", changes = onboarding("ed") + UNLINKED),
    Shot("assistant-pronote", changes = onboarding("ed") + UNLINKED + PRONOTE_ONLY),
    Shot("assistant-pronote-qr", taps = listOf("QR code"), changes = onboarding("ed") + UNLINKED + PRONOTE_ONLY),
    Shot("assistant-pronote-qr-tablette", taps = listOf("QR code"), screen = TABLET, changes = onboarding("ed") + UNLINKED + PRONOTE_ONLY),
    Shot("assistant-google", changes = onboarding("google") + UNLINKED),
    Shot("assistant-preferences", changes = onboarding("preferences")),
    Shot("assistant-apercu", changes = onboarding("tour")),
    Shot("assistant-fin", changes = onboarding("done")),
    Shot("annonce", startup = true),
    Shot("parametres", "/app/-/settings"),
    Shot("affichage", "/app/-/settings/affichage"),
    Shot("general", "/app/-/settings/general"),
    Shot("notifications", "/app/-/settings/notifications"),
    Shot("connexions", "/app/-/settings/connexions"),
    Shot(
        "assistant-ia", "/app/-/settings/connexions", listOf("Claude (Anthropic)", "OVHcloud (gratuit)"), scrollTo = "Activer",
        changes = mapOf("GET /api/ai" to """{"settings":null}"""),
    ),
    Shot("assistant-ia-active", "/app/-/settings/connexions", scrollTo = "Désactiver et supprimer", changes = keylessAi("ok")),
    Shot("assistant-ia-limite", "/app/-/settings/connexions", scrollTo = "Désactiver et supprimer", changes = keylessAi("quota")),
    Shot(
        "assistant-ia-tablette", "/app/-/settings/connexions", scrollTo = "Désactiver et supprimer", screen = TABLET,
        changes = keylessAi("ok"),
    ),
    Shot("temps-libre", "/app/-/settings/temps-libre"),
    Shot("compte", "/app/-/settings/securite"),
    Shot(
        "compte-appareils", "/app/-/settings/securite", listOf("Retirer Pixel 9"),
        changes = mapOf(
            "GET /api/account/trusted-devices" to """{"devices":[
                {"id":"d-1","name":"Pixel 9","createdAt":"2026-12-28T18:05:00Z","lastUsedAt":"2026-12-29T07:40:00Z"},
                {"id":"d-2","name":"SM-X810","createdAt":"2026-12-29T09:12:00Z","lastUsedAt":null}]}""",
        ),
    ),
    Shot("a-propos", "/app/-/settings/a-propos"),
    Shot(
        "nouveautes", "/app/-/more", listOf("Nouveautés"),
        changes = mapOf(
            "GET /api/app/release" to """{"unread":false,"release":{"tag":"v1.2.0","version":"1.2.0","title":"L’application Android devient native","notes":"## Nouveautés\n\n- **Couleurs de votre fond d’écran** sur Android 12 et plus.\n- Agenda en vue jour, 3 jours et semaine.\n- Cochez vos devoirs même hors ligne.","publishedAt":"2026-12-27T18:16:02.561Z","commits":[]}}""",
        ),
    ),
    Shot("parametres-tablette", "/app/-/settings", screen = TABLET),
    Shot("accueil"),
    Shot("cahier", "/app/-/homeworks"),
    Shot("cahier-jour", "/app/-/homeworks", listOf("Par jour")),
    Shot("tache", taps = listOf("Réserver la salle")),
    Shot("planifier", taps = listOf("Réserver la salle", "Planifier")),
    Shot("devoir", "/app/-/homeworks", listOf("Mathématiques")),
    Shot("note", "/app/-/grades", listOf("Mathématiques")),
    Shot("notes-competences", "/app/-/grades", listOf("1er Trimestre")),
    Shot("notes-competences-liste", "/app/-/grades", listOf("1er Trimestre", "Notes")),
    Shot("note-competences", "/app/-/grades", listOf("1er Trimestre", "Communiquer à l’oral")),
    Shot("note-et-competences", "/app/-/grades", listOf("1er Trimestre", "Notes", "Schématiser")),
    Shot("notes-competences-tablette", "/app/-/grades", listOf("1er Trimestre"), screen = TABLET),
    Shot("hors-ligne", offline = true),
    Shot("injoignable", unreachable = true),
    Shot(
        "cahier-vide", "/app/-/homeworks",
        changes = mapOf(
            "GET /api/tasks" to """{"tasks":[]}""",
            "GET /api/ecoledirecte/homework" to """{"days":{},"complete":true}""",
        ),
    ),
    Shot("chargement-accueil", loading = true),
    Shot("chargement-cahier", "/app/-/homeworks", loading = true),
    Shot("chargement-agenda", "/app/-/agenda", loading = true),
    Shot("chargement-notes", "/app/-/grades", loading = true),
    Shot("chargement-messagerie", "/app/-/messaging", loading = true),
    Shot("chargement-tablette", loading = true, screen = TABLET),
    Shot("accueil-vert", wallpaper = 0xFF3E7D4F),
    Shot("accueil-orange", wallpaper = 0xFFC2571A),
    Shot("accueil-rose", wallpaper = 0xFFB0407A),
    Shot("agenda-vert", "/app/-/agenda", wallpaper = 0xFF3E7D4F),
    Shot("notes-orange", "/app/-/grades", wallpaper = 0xFFC2571A),
    Shot("grande-police", fontScale = 1.6f),
    Shot("reglages-grande-police", "/app/-/settings/connexions", fontScale = 1.6f),
    Shot("nouvelle-tache", taps = listOf("Nouvelle tâche")),
    Shot("notes", "/app/-/grades"),
    Shot("notes-graphiques", "/app/-/grades", listOf("Graphiques")),
    Shot("agenda", "/app/-/agenda"),
    Shot("agenda-semaine", "/app/-/agenda", listOf("Semaine")),
    Shot("agenda-jour", "/app/-/agenda", listOf("Jour", "Période suivante")),
    Shot("agenda-cours", "/app/-/agenda", listOf("Période suivante", "Mathématiques, Cours, 08:00 – 09:00, B12")),
    Shot("agenda-tablette", "/app/-/agenda", screen = TABLET),
    Shot("plus", "/app/-/more"),
    Shot("messagerie", "/app/-/messaging"),
    Shot("message", "/app/-/messaging", listOf("Sortie au musée des sciences")),
    Shot("message-ecrire", "/app/-/messaging", listOf("Sortie au musée des sciences", "Répondre")),
    Shot("gmail", "/app/-/gmail"),
    Shot("gmail-conversation", "/app/-/gmail", listOf("Projet de SVT")),
    Shot("vie-scolaire", "/app/-/more", listOf("Vie scolaire")),
    Shot("documents", "/app/-/more", listOf("Documents")),
    Shot("messagerie-tablette", "/app/-/messaging", listOf("Sortie au musée des sciences"), screen = TABLET),
    Shot("accueil-tablette", screen = TABLET),
    Shot("cahier-tablette", "/app/-/homeworks", screen = TABLET),
    Shot("notes-tablette", "/app/-/grades", screen = TABLET),
    Shot("admin-verrouille", "/app/-/admin"),
    Shot("admin-code", "/app/-/admin", listOf("Saisir le code")),
    Shot("admin", "/app/-/admin", changes = ADMIN),
    Shot("admin-invitations", "/app/-/admin/invitations"),
    Shot("admin-inviter", "/app/-/admin/invitations", listOf("Inviter quelqu’un", "Administrateur")),
    Shot(
        "admin-lien", "/app/-/admin/invitations", listOf("Inviter quelqu’un", "Créer le lien"),
        changes = mapOf("POST /api/admin/invitations" to """{"url":"https://panel.test/invite/demo-3f9a1c72","expiresAt":"2027-01-02T10:00:00Z"}"""),
    ),
    Shot("admin-comptes", "/app/-/admin/comptes", changes = ADMIN),
    Shot("admin-comptes-verrouille", "/app/-/admin/comptes"),
    Shot("admin-compte", "/app/-/admin/comptes", listOf("Sam Bernard"), changes = ADMIN),
    Shot("admin-compte-supprimer", "/app/-/admin/comptes", listOf("Sam Bernard", "Supprimer définitivement"), changes = ADMIN),
    Shot("admin-annonces", "/app/-/admin/annonces", changes = ADMIN),
    Shot("admin-annonce", "/app/-/admin/annonces", listOf("Maintenance ce soir"), changes = ADMIN),
    Shot("admin-annonce-nouvelle", "/app/-/admin/annonces", listOf("Nouvelle annonce"), changes = ADMIN),
    Shot("admin-journaux", "/app/-/admin/journaux", changes = ADMIN),
    Shot("admin-journal", "/app/-/admin/journaux", listOf("unhandled_error"), changes = ADMIN),
    Shot("admin-journaux-filtres", "/app/-/admin/journaux", listOf("Filtrer"), changes = ADMIN),
    Shot("admin-audit", "/app/-/admin/audit", changes = ADMIN),
    Shot("admin-synchronisations", "/app/-/admin/synchronisations", changes = ADMIN),
    Shot("admin-maintenance", "/app/-/admin/maintenance", changes = ADMIN),
    Shot("admin-tablette", "/app/-/admin", listOf("Comptes"), screen = TABLET, changes = ADMIN),
    Shot("admin-comptes-grande-police", "/app/-/admin/comptes", changes = ADMIN, fontScale = 1.6f),
)
