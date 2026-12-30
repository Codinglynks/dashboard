package app.panel.dashboard.ui

import android.app.Application
import androidx.compose.ui.test.junit4.v2.createComposeRule
import app.panel.dashboard.ui.navigation.PageRequest
import app.panel.dashboard.ui.navigation.PanelApp
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Verrou de Panel Admin : le code ouvre la rubrique demandée, et une action refusée reprend après lui. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = Application::class, qualifiers = "fr-w411dp-h891dp-xhdpi")
class AdminTest {
    @get:Rule
    val compose = createComposeRule()

    private val panel = FakePanel(STARTUP_DEFAULTS)

    private fun open(page: String) {
        compose.mainClock.autoAdvance = false
        val container = panel.container()
        val request = PageRequest()
        compose.setContent { PanelApp(container, request) }
        compose.settle(panel)
        request.url = page
        compose.settle(panel)
    }

    private fun giveCode() {
        compose.type("Code à 6 chiffres", "123456", panel)
        compose.tap("Valider", panel)
    }

    @Test
    fun codeOpensTheSection() {
        open("/app/-/admin")
        assertTrue(compose.shows("Accès protégé"))
        compose.tap("Rôles, accès et méthodes de connexion", panel)
        assertFalse(compose.shows("Sam Bernard"))
        giveCode()
        assertTrue(compose.shows("Sam Bernard"))
    }

    /** Application fermée sans quitter Panel Admin : ce qu'un appareil de confiance avait ouvert est redemandé. */
    @Test
    fun deviceUnlockDoesNotSurviveRestart() {
        panel.answer(
            "GET /api/auth/session",
            """{"authenticated":true,"csrfToken":"t","user":{"id":"u-admin","displayName":"Alex Martin","role":"admin",
                "adminUnlockSeconds":600,"adminUnlockedByDevice":true}}""",
        )
        open("/app/-/admin/comptes")
        assertTrue(compose.shows("Validez votre code"))
        assertFalse(compose.shows("Sam Bernard"))
    }

    @Test
    fun cancelledCodeKeepsTheSectionClosed() {
        open("/app/-/admin")
        compose.tap("Rôles, accès et méthodes de connexion", panel)
        compose.tap("Annuler", panel)
        assertTrue(compose.shows("Accès protégé"))
        assertFalse(compose.shows("Sam Bernard"))
    }

    @Test
    fun expiredCodeIsAskedAgainWithoutLosingTheForm() {
        open("/app/-/admin/annonces")
        compose.tap("Saisir le code", panel)
        giveCode()
        compose.tap("Nouvelle annonce", panel)
        compose.type("Titre", "Panne ce soir", panel)
        compose.type("Message", "Retour demain.", panel)
        // Le délai s'est écoulé pendant la saisie.
        panel.refuse("POST /api/admin/announcements", 403, "admin_locked")
        compose.tap("Publier", panel)
        assertTrue(compose.shows("Code à 6 chiffres"))
        assertTrue(compose.shows("Panne ce soir"))
        giveCode()
        assertFalse(compose.shows("Panne ce soir"))
        assertTrue(compose.shows("Maintenance ce soir à 22 h"))
    }
}
