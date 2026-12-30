package app.panel.dashboard.ui.navigation

import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.Easing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.navigation.NavBackStackEntry
import androidx.navigation.NavController
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigationevent.NavigationEvent
import app.panel.dashboard.ui.components.Arriving
import kotlin.reflect.KClass

/**
 * Passage d'une page à l'autre : les deux glissent ensemble, sur toute la largeur. Entre deux onglets, la page vient du côté
 * de l'onglet touché ; une page ouverte arrive de la droite et repart par là. Pendant le geste de retour, elles suivent le doigt.
 */
class PageMotion(private val controller: NavController, private val tabs: List<KClass<out Any>>) {
    /** Côté d'où vient la page : 1 pour la droite, -1 pour la gauche, `null` si l'une des deux n'est pas un onglet. */
    private fun side(from: NavBackStackEntry, to: NavBackStackEntry): Int? {
        val start = tabs.indexOfFirst { from.destination.hasRoute(it) }
        val end = tabs.indexOfFirst { to.destination.hasRoute(it) }
        return if (start < 0 || end < 0) null else if (end >= start) 1 else -1
    }

    /**
     * Retour commencé avant la fin de l'ouverture : la bibliothèque garde alors les animations de l'ouverture, à rejouer
     * dans l'autre sens.
     */
    private fun turnsBack(to: NavBackStackEntry) = to.id == controller.previousBackStackEntry?.id

    private fun arrive(side: Int, easing: Easing = Arriving) = slideInHorizontally(tween(SLIDE_MILLIS, easing = easing)) { side * it }

    private fun leave(side: Int, easing: Easing = Arriving) = slideOutHorizontally(tween(SLIDE_MILLIS, easing = easing)) { -side * it }

    fun enter(from: NavBackStackEntry, to: NavBackStackEntry): EnterTransition =
        if (turnsBack(to)) arrive(side(from, to) ?: -1, LinearEasing) else arrive(side(from, to) ?: 1)

    fun exit(from: NavBackStackEntry, to: NavBackStackEntry): ExitTransition =
        if (turnsBack(to)) leave(side(from, to) ?: -1, LinearEasing) else leave(side(from, to) ?: 1)

    fun popEnter(from: NavBackStackEntry, to: NavBackStackEntry): EnterTransition = arrive(side(from, to) ?: -1)

    fun popExit(from: NavBackStackEntry, to: NavBackStackEntry): ExitTransition = leave(side(from, to) ?: -1)

    fun gestureEnter(edge: Int): EnterTransition = arrive(opposite(edge), LinearEasing)

    fun gestureExit(edge: Int): ExitTransition = leave(opposite(edge), LinearEasing)

    /** Le doigt parti du bord droit pousse la page vers la gauche : la précédente vient de la droite. */
    private fun opposite(edge: Int) = if (edge == NavigationEvent.EDGE_RIGHT) 1 else -1

    private companion object {
        const val SLIDE_MILLIS = 350
    }
}
