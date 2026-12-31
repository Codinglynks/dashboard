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
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpRect
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.width
import app.panel.dashboard.ui.navigation.PageRequest
import app.panel.dashboard.ui.navigation.PageShift
import app.panel.dashboard.ui.navigation.PanelApp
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

/** Passage d'une page à l'autre : le court glissement d'Android, sans changement de taille, jusque dans le geste de retour. */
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

    private fun assertSlides(edge: Int) {
        val rest = settings.place()
        drag(edge, 0.2f, 0.5f)
        val moved = settings.place()
        assertTrue(moved.left - rest.left in 48.dp..PageShift)
        assertEquals(rest.width.value, moved.width.value, 0.5f)
        val beneath = more.place().left
        compose.runOnUiThread { back.onBackPressed() }
        compose.settle(panel)
        assertTrue(more.place().left - beneath in 1.dp..48.dp)
        assertFalse(compose.shows("Thème et couleurs"))
    }

    @Test
    fun gestureFromTheLeftSlidesThePage() = assertSlides(BackEventCompat.EDGE_LEFT)

    @Test
    fun gestureFromTheRightSlidesItTheSameWay() = assertSlides(BackEventCompat.EDGE_RIGHT)

    @Test
    fun cancelledGestureBringsThePageBack() {
        val rest = settings.place()
        drag(BackEventCompat.EDGE_RIGHT, 0.4f)
        compose.runOnUiThread { back.dispatchOnBackCancelled() }
        compose.settle(panel)
        assertEquals(rest, settings.place())
        assertFalse(compose.shows("Vie scolaire"))
    }

    /** Geste relâché aussitôt, à n'importe quelle image : les deux pages glissent dans le même sens. */
    @Test
    fun quickGestureSlidesBothPagesTheSameWay() {
        for (frames in 0..3) {
            val rest = settings.place().left
            compose.runOnUiThread { back.dispatchOnBackStarted(event(0f, BackEventCompat.EDGE_RIGHT)) }
            frames(frames)
            compose.runOnUiThread {
                back.dispatchOnBackProgressed(event(0.1f, BackEventCompat.EDGE_RIGHT))
                back.onBackPressed()
            }
            val leaving = mutableListOf<Dp>()
            val coming = mutableListOf<Dp>()
            repeat(30) {
                frames(1)
                if (compose.shows("Thème et couleurs") && compose.shows("Vie scolaire")) {
                    leaving += settings.place().left - rest
                    coming += more.place().left
                }
            }
            compose.settle(panel)
            val message = "relâché après $frames images"
            assertTrue(message, leaving.size > 3)
            assertTrue(message, leaving.all { it in 0.dp..PageShift } && leaving == leaving.sorted())
            assertTrue(message, coming.all { more.place().left - it in 0.dp..PageShift } && coming == coming.sorted())
            compose.tap("Paramètres", panel)
        }
    }

    /** Retour commencé pendant l'ouverture : la page repart d'où elle venait. */
    @Test
    fun gestureDuringTheOpeningTurnsItBack() {
        compose.runOnUiThread { back.onBackPressed() }
        compose.settle(panel)
        compose.onAllNodes(hasText("Paramètres")).onFirst().performSemanticsAction(SemanticsActions.OnClick)
        frames(7)
        val opened = settings.place().left
        drag(BackEventCompat.EDGE_RIGHT, 0.1f, 0.3f)
        assertTrue(settings.place().left > opened)
        compose.runOnUiThread { back.onBackPressed() }
        compose.settle(panel)
        assertTrue(compose.shows("Vie scolaire"))
        assertFalse(compose.shows("Thème et couleurs"))
    }
}
