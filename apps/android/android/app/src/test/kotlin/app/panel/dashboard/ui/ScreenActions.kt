package app.panel.dashboard.ui

import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.hasAnyDescendant
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.ComposeContentTestRule
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextInput
import org.robolectric.shadows.ShadowLooper

/** Laisse arriver les réponses et finir les animations ; un indicateur de chargement ne s'arrête jamais. */
fun ComposeContentTestRule.settle(panel: FakePanel) {
    var quiet = 0
    repeat(80) {
        // Compose ne l'annonce plus seul après le premier test : la boucle de messages a changé.
        Snapshot.sendApplyNotifications()
        ShadowLooper.idleMainLooper()
        mainClock.advanceTimeBy(64)
        if (panel.running.get() == 0) quiet++ else quiet = 0
        if (quiet > 24) return
        Thread.sleep(4)
    }
}

fun ComposeContentTestRule.shows(label: String) =
    onAllNodes(hasText(label, substring = true) or hasContentDescription(label, substring = true)).fetchSemanticsNodes().isNotEmpty()

fun ComposeContentTestRule.tap(label: String, panel: FakePanel) {
    // Par l'action d'accessibilité : l'élément peut être plus bas dans la page.
    val node = onAllNodes(hasText(label, substring = true) or hasContentDescription(label, substring = true)).onFirst()
    if (SemanticsActions.OnClick in node.fetchSemanticsNode().config) node.performSemanticsAction(SemanticsActions.OnClick) else node.performClick()
    settle(panel)
}

fun ComposeContentTestRule.scrollTo(label: String, panel: FakePanel) {
    // Pas de performScrollTo : il refuse une horloge arrêtée. L'élément est amené au milieu de la zone qui défile.
    val target = onAllNodes(hasText(label, substring = true)).onFirst().fetchSemanticsNode()
    val area = onAllNodes(hasScrollAction() and hasAnyDescendant(hasText(label, substring = true))).onLast()
    val distance = target.positionInRoot.y + target.size.height / 2f - area.fetchSemanticsNode().boundsInRoot.center.y
    area.performSemanticsAction(SemanticsActions.ScrollBy) { it(0f, distance) }
    settle(panel)
}

fun ComposeContentTestRule.type(field: String, text: String, panel: FakePanel) {
    onAllNodes(hasSetTextAction() and hasText(field, substring = true)).onFirst().performTextInput(text)
    settle(panel)
}
