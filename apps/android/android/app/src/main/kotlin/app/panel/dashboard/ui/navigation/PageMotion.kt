package app.panel.dashboard.ui.navigation

import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.Easing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.layout.layout
import androidx.compose.ui.unit.dp
import androidx.navigation.NavBackStackEntry
import androidx.navigation.NavController
import androidx.navigation.NavDestination.Companion.hasRoute
import app.panel.dashboard.ui.components.Emphasized
import kotlin.reflect.KClass

/** Distance parcourue par une page. */
val PageShift = 96.dp

/**
 * Passage d'une page à l'autre, avec les valeurs d'Android pour ses propres écrans (`activity_open_*` et `activity_close_*`) :
 * les deux pages glissent un peu, celle du dessus apparaît ou s'efface vite. Entre deux onglets, la page vient du côté de
 * l'onglet touché ; une page ouverte arrive de la droite et repart par là. [shift] : [PageShift] en pixels.
 */
class PageMotion(private val controller: NavController, private val tabs: List<KClass<out Any>>, private val shift: Int) {
    /** Côté d'où vient la page : 1 pour la droite, -1 pour la gauche, `null` si l'une des deux n'est pas un onglet. */
    private fun side(from: NavBackStackEntry, to: NavBackStackEntry): Int? {
        val start = tabs.indexOfFirst { from.destination.hasRoute(it) }
        val end = tabs.indexOfFirst { to.destination.hasRoute(it) }
        return if (start < 0 || end < 0) null else if (end >= start) 1 else -1
    }

    /**
     * Retour commencé avant la fin de l'ouverture : la bibliothèque garde alors les animations de l'ouverture, à remplacer
     * par celles du geste.
     */
    private fun turnsBack(to: NavBackStackEntry) = to.id == controller.previousBackStackEntry?.id

    private fun arrive(side: Int, easing: Easing = Emphasized) = slideInHorizontally(tween(SLIDE_MILLIS, easing = easing)) { side * shift }

    private fun leave(side: Int, easing: Easing = Emphasized) = slideOutHorizontally(tween(SLIDE_MILLIS, easing = easing)) { -side * shift }

    fun enter(from: NavBackStackEntry, to: NavBackStackEntry): EnterTransition =
        if (turnsBack(to)) gestureEnter(from, to) else arrive(side(from, to) ?: 1) + fadeIn(tween(FADE_MILLIS, 50, LinearEasing))

    fun exit(from: NavBackStackEntry, to: NavBackStackEntry): ExitTransition =
        if (turnsBack(to)) gestureExit(from, to) else leave(side(from, to) ?: 1)

    fun popEnter(from: NavBackStackEntry, to: NavBackStackEntry): EnterTransition = arrive(side(from, to) ?: -1)

    fun popExit(from: NavBackStackEntry, to: NavBackStackEntry): ExitTransition =
        leave(side(from, to) ?: -1) + fadeOut(tween(FADE_MILLIS, 35, LinearEasing))

    /** Geste de retour : la page s'efface sur le premier tiers, puis la précédente apparaît. Jamais les deux à la fois. */
    fun gestureEnter(from: NavBackStackEntry, to: NavBackStackEntry): EnterTransition =
        arrive(side(from, to) ?: -1, Following) + fadeIn(tween(SLIDE_MILLIS - SWAP_MILLIS, SWAP_MILLIS, LinearEasing))

    fun gestureExit(from: NavBackStackEntry, to: NavBackStackEntry): ExitTransition =
        leave(side(from, to) ?: -1, Following) + fadeOut(tween(SWAP_MILLIS, easing = LinearEasing))

    private companion object {
        const val SLIDE_MILLIS = 450
        const val FADE_MILLIS = 83

        /** 35 % du geste : seuil d'Android entre la page qui s'efface et la précédente. */
        const val SWAP_MILLIS = SLIDE_MILLIS * 35 / 100

        /** Courbe d'Android pour ce qui suit le doigt. */
        val Following = CubicBezierEasing(0f, 0f, 0f, 1f)
    }
}

/**
 * Pages plus larges que l'écran de [PageShift] de chaque côté, comme `<extend>` dans les animations d'Android : pendant que l'une
 * glisse, l'autre ne dépasse pas au bord. Leur contenu garde la largeur de l'écran avec [PageShift] de marge.
 */
fun Modifier.overflowSides() = clipToBounds().layout { measurable, constraints ->
    val extra = PageShift.roundToPx()
    val wide = measurable.measure(constraints.copy(minWidth = constraints.minWidth + 2 * extra, maxWidth = constraints.maxWidth + 2 * extra))
    layout(wide.width - 2 * extra, wide.height) { wide.place(-extra, 0) }
}
