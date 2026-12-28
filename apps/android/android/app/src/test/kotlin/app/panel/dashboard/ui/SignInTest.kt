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

private const val SESSION = "GET /api/auth/session"
private const val QUESTION =
    """{"status":"ecoledirecte_mfa","challengeId":"c","question":"Mois de naissance ?","propositions":["Janvier","Mars"]}"""
private const val CODE = """{"status":"totp_required","challengeId":"c"}"""

/** Connexions en plusieurs étapes : la dernière ouvre bien Panel, même si la réponse se fait attendre. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = Application::class, qualifiers = "fr-w411dp-h891dp-xhdpi")
class SignInTest {
    @get:Rule
    val compose = createComposeRule()

    private val panel = FakePanel(STARTUP_DEFAULTS).apply { latency = 30 }

    private fun open(page: String? = null) {
        compose.mainClock.autoAdvance = false
        val container = panel.container()
        val request = PageRequest()
        compose.setContent { PanelApp(container, request) }
        compose.settle(panel)
        page?.let { request.url = it }
        compose.settle(panel)
    }

    private fun signedOut() = panel.answer(SESSION, """{"authenticated":false,"csrfToken":"t"}""")

    private fun signedIn() = panel.answer(
        SESSION,
        """{"authenticated":true,"csrfToken":"t","user":{"id":"u-admin","displayName":"Alex Martin","role":"user"}}""",
    )

    private fun fillSchoolForm() {
        compose.type("Identifiant École Directe", "alex", panel)
        compose.type("Mot de passe École Directe", "secret", panel)
    }

    @Test
    fun schoolQuestionOpensPanel() {
        signedOut()
        panel.answer("POST /api/auth/ecoledirecte/login", QUESTION)
        open()
        fillSchoolForm()
        compose.tap("Se connecter", panel)
        compose.tap("Mars", panel)
        signedIn()
        compose.tap("Valider", panel)
        assertTrue(compose.shows("Dernières notes"))
    }

    @Test
    fun codeAfterSchoolQuestionOpensPanel() {
        signedOut()
        panel.answer("POST /api/auth/ecoledirecte/login", QUESTION)
        panel.answer("POST /api/auth/ecoledirecte/mfa", CODE)
        open()
        fillSchoolForm()
        compose.tap("Se connecter", panel)
        compose.tap("Mars", panel)
        compose.tap("Valider", panel)
        compose.type("Code à 6 chiffres", "123456", panel)
        signedIn()
        compose.tap("Valider", panel)
        assertTrue(compose.shows("Dernières notes"))
    }

    @Test
    fun codeOfPanelAccountOpensPanel() {
        signedOut()
        panel.answer("POST /api/auth/login", CODE)
        open()
        compose.tap("Compte Panel", panel)
        compose.type("Nom d’utilisateur", "alex", panel)
        compose.type("Mot de passe", "secret", panel)
        compose.tap("Se connecter", panel)
        compose.type("Code à 6 chiffres", "123456", panel)
        signedIn()
        compose.tap("Valider", panel)
        assertTrue(compose.shows("Dernières notes"))
    }

    @Test
    fun schoolQuestionReconnectsFromSettings() {
        val status = """{"linked":true,"displayName":"Alex","selectedStudentId":1,"students":[{"id":1,"name":"Alex"}],"needsReauth":"""
        panel.answer("GET /api/ecoledirecte/status", "$status true}")
        panel.answer("POST /api/ecoledirecte/link", QUESTION)
        open("/app/-/settings/connexions")
        assertTrue(compose.shows("La session École Directe a expiré."))
        compose.tap("Se reconnecter", panel)
        fillSchoolForm()
        compose.tap("Rattacher École Directe", panel)
        compose.tap("Mars", panel)
        panel.answer("GET /api/ecoledirecte/status", "$status false}")
        compose.tap("Valider", panel)
        assertFalse(compose.shows("La session École Directe a expiré."))
        assertFalse(compose.shows("Identifiant École Directe"))
    }
}
