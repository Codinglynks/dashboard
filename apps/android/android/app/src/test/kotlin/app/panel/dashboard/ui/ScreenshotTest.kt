package app.panel.dashboard.ui

import android.app.Application
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import app.panel.dashboard.domain.PanelClock
import app.panel.dashboard.ui.navigation.PageRequest
import app.panel.dashboard.ui.navigation.PanelApp
import app.panel.dashboard.ui.theme.LocalColorOverride
import com.github.takahirom.roborazzi.captureScreenRoboImage
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.ParameterizedRobolectricTestRunner.Parameters
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowLooper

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

    @Test
    fun rendersWithoutError() {
        RuntimeEnvironment.setQualifiers("fr-${shot.screen}${if (dark) "-night" else "-notnight"}-xhdpi")
        RuntimeEnvironment.setFontScale(shot.fontScale)
        compose.mainClock.autoAdvance = false
        val container = panel.container()
        val request = PageRequest()
        panel.offline = shot.unreachable
        compose.setContent {
            CompositionLocalProvider(LocalColorOverride provides shot.wallpaper?.let(::wallpaper)) { PanelApp(container, request) }
        }
        settle()
        shot.page?.let { request.url = it }
        settle()
        shot.taps.forEach {
            // Par l'action d'accessibilité : l'élément peut être plus bas dans la page.
            val node = find(it)
            if (SemanticsActions.OnClick in node.fetchSemanticsNode().config) node.performSemanticsAction(SemanticsActions.OnClick) else node.performClick()
            settle()
        }
        if (shot.offline) {
            panel.offline = true
            container.connectivity.report(offline = true, savedAt = PanelClock.millis())
            settle()
        }
        captureScreenRoboImage("build/captures/${shot.name}-${if (dark) "sombre" else "clair"}.png")
        assertEquals("Requêtes sans réponse enregistrée", emptySet<String>(), panel.missing)
    }

    private fun find(label: String): SemanticsNodeInteraction =
        compose.onAllNodes(hasText(label, substring = true) or hasContentDescription(label, substring = true)).onFirst()

    /** Laisse arriver les réponses et finir les animations ; un indicateur de chargement ne s'arrête jamais. */
    private fun settle() {
        var quiet = 0
        repeat(80) {
            // Compose ne l'annonce plus seul après le premier test : la boucle de messages a changé.
            Snapshot.sendApplyNotifications()
            ShadowLooper.idleMainLooper()
            compose.mainClock.advanceTimeBy(64)
            if (panel.running.get() == 0) quiet++ else quiet = 0
            if (quiet > 24) return
            Thread.sleep(4)
        }
    }
}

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
