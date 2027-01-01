package app.panel.dashboard.ui

import android.app.Application
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.junit4.v2.createComposeRule
import app.panel.dashboard.domain.PanelClock
import app.panel.dashboard.ui.navigation.PageRequest
import app.panel.dashboard.ui.navigation.PanelApp
import app.panel.dashboard.ui.theme.LocalColorOverride
import com.github.takahirom.roborazzi.captureScreenRoboImage
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.ParameterizedRobolectricTestRunner.Parameters
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Chaque écran affiché avec les données de l'API factice, en clair et en sombre. `./gradlew recordRoborazziDebug` en
 * enregistre les images dans build/captures (docs/android.md).
 */
@RunWith(ParameterizedRobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = Application::class)
abstract class ScreenshotTest(private val shot: Shot, private val dark: Boolean) {
    @get:Rule
    val compose = createComposeRule()

    private val panel = FakePanel(if (shot.startup) shot.changes else STARTUP_DEFAULTS + shot.changes)

    @After
    fun release() = panel.release()

    @Test
    fun rendersWithoutError() {
        RuntimeEnvironment.setQualifiers("fr-${shot.screen}${if (dark) "-night" else "-notnight"}-xhdpi")
        RuntimeEnvironment.setFontScale(shot.fontScale)
        compose.mainClock.autoAdvance = false
        val container = panel.container()
        val request = PageRequest()
        panel.offline = shot.unreachable
        if (shot.loading) panel.held = PAGE_DATA
        compose.setContent {
            CompositionLocalProvider(LocalColorOverride provides shot.wallpaper?.let(::wallpaper)) { PanelApp(container, request) }
        }
        compose.settle(panel)
        shot.page?.let { request.url = it }
        compose.settle(panel)
        shot.taps.forEach { compose.tap(it, panel) }
        shot.scrollTo?.let { compose.scrollTo(it, panel) }
        if (shot.offline) {
            panel.offline = true
            container.connectivity.report(offline = true, savedAt = PanelClock.millis())
            compose.settle(panel)
        }
        captureScreenRoboImage("build/captures/${shot.name}-${if (dark) "sombre" else "clair"}.png")
        assertEquals("Requêtes sans réponse enregistrée", emptySet<String>(), panel.missing)
    }
}

/** Tout sauf la session et les comptes reliés, sans lesquels aucune page ne s'ouvre. */
private val PAGE_DATA = Regex("/api/(?!auth/|announcements|app/|.*/status$)")

/* Un thème par classe : Gradle les joue en parallèle. */

class LightScreenshotTest(shot: Shot) : ScreenshotTest(shot, dark = false) {
    companion object {
        @JvmStatic
        @Parameters(name = "{0}")
        fun shots() = selectedShots()
    }
}

class DarkScreenshotTest(shot: Shot) : ScreenshotTest(shot, dark = true) {
    companion object {
        @JvmStatic
        @Parameters(name = "{0}")
        fun shots() = selectedShots()
    }
}

/** `-Pshots=<expression>` ne joue que les écrans dont le nom correspond. */
private fun selectedShots() = System.getProperty("shots").let { only -> SHOTS.filter { only == null || Regex(only) in it.name } }
