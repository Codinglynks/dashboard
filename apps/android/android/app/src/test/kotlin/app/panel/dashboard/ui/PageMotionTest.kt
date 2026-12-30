package app.panel.dashboard.ui

import android.app.Application
import androidx.activity.BackEventCompat
import androidx.activity.ComponentActivity
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.unit.DpRect
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.width
import app.panel.dashboard.ui.navigation.PageRequest
import app.panel.dashboard.ui.navigation.PanelApp
import kotlin.math.abs
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowLooper

/** Geste de retour : les deux pages glissent côte à côte avec le doigt, sans changer de taille. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = Application::class, qualifiers = "fr-w400dp-h891dp-night-xhdpi")
class PageMotionTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val panel = FakePanel(STARTUP_DEFAULTS)
    private val back get() = compose.activity.onBackPressedDispatcher

    @Before
    fun openSettings() {
        compose.mainClock.autoAdvance = false
        val container = panel.container()
        val request = PageRequest()
        compose.setContent { PanelApp(container, request) }
        compose.settle(panel)
        request.url = "/app/-/more"
        compose.settle(panel)
        compose.tap("Paramètres", panel)
    }

    /** Ligne propre à chaque page. */
    private val settings get() = compose.onAllNodes(hasText("Thème et couleurs")).onFirst()
    private val more get() = compose.onAllNodes(hasText("Vie scolaire")).onFirst()

    private fun SemanticsNodeInteraction.place(): DpRect = getUnclippedBoundsInRoot()

    private fun frames(count: Int) = repeat(count) {
        Snapshot.sendApplyNotifications()
        ShadowLooper.idleMainLooper()
        compose.mainClock.advanceTimeByFrame()
    }

    private fun event(progress: Float, edge: Int) = BackEventCompat(0f, 0f, progress, edge)

    private fun drag(edge: Int, vararg steps: Float) {
        compose.runOnUiThread { back.dispatchOnBackStarted(event(0f, edge)) }
        frames(3)
        steps.forEach {
            compose.runOnUiThread { back.dispatchOnBackProgressed(event(it, edge)) }
            frames(3)
        }
    }

    private fun assertFollows(edge: Int, direction: Int) {
        val rest = settings.place()
        drag(edge, 0.2f, 0.5f)
        val moved = settings.place()
        assertEquals(rest.left.value + direction * 200f, moved.left.value, 2f)
        assertEquals(rest.width.value, moved.width.value, 0.5f)
        val beneath = more.place().left.value
        compose.runOnUiThread { back.onBackPressed() }
        compose.settle(panel)
        assertEquals(more.place().left.value - direction * 200f, beneath, 2f)
        assertFalse(compose.shows("Thème et couleurs"))
    }

    @Test
    fun leftEdgePushesThePageToTheRight() = assertFollows(BackEventCompat.EDGE_LEFT, 1)

    @Test
    fun rightEdgePushesThePageToTheLeft() = assertFollows(BackEventCompat.EDGE_RIGHT, -1)

    @Test
    fun cancelledGestureBringsThePageBack() {
        val rest = settings.place()
        drag(BackEventCompat.EDGE_RIGHT, 0.4f)
        compose.runOnUiThread { back.dispatchOnBackCancelled() }
        compose.settle(panel)
        assertEquals(rest, settings.place())
        assertFalse(compose.shows("Vie scolaire"))
    }

    /** Geste relâché aussitôt, à n'importe quelle image : les deux pages restent côte à côte. */
    @Test
    fun quickGestureKeepsThePagesSideBySide() {
        for (frames in 0..3) {
            compose.runOnUiThread { back.dispatchOnBackStarted(event(0f, BackEventCompat.EDGE_RIGHT)) }
            frames(frames)
            compose.runOnUiThread {
                back.dispatchOnBackProgressed(event(0.1f, BackEventCompat.EDGE_RIGHT))
                back.onBackPressed()
            }
            val seen = mutableListOf<Float>()
            repeat(30) {
                frames(1)
                if (compose.shows("Thème et couleurs") && compose.shows("Vie scolaire")) {
                    seen += abs(settings.place().left.value - more.place().left.value)
                }
            }
            assertTrue(seen.size > 3)
            // Les deux lignes ont la même marge : une largeur d'écran les sépare.
            seen.forEach { assertEquals("relâché après $frames images", 400f, it, 2f) }
            compose.settle(panel)
            compose.tap("Paramètres", panel)
        }
    }

    /** Retour commencé pendant l'ouverture : la page repart d'où elle venait, sans laisser de vide. */
    @Test
    fun gestureDuringTheOpeningTurnsItBack() {
        compose.runOnUiThread { back.onBackPressed() }
        compose.settle(panel)
        compose.onAllNodes(hasText("Paramètres")).onFirst().performSemanticsAction(SemanticsActions.OnClick)
        frames(7)
        val opened = settings.place().left
        drag(BackEventCompat.EDGE_RIGHT, 0.1f, 0.3f)
        assertTrue(settings.place().left > opened)
        assertTrue(settings.place().left - more.place().left <= 400.dp)
        compose.runOnUiThread { back.onBackPressed() }
        compose.settle(panel)
        assertTrue(compose.shows("Vie scolaire"))
        assertFalse(compose.shows("Thème et couleurs"))
    }
}
