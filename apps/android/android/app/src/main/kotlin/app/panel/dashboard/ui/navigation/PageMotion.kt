package app.panel.dashboard.ui.navigation

import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.FiniteAnimationSpec
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.ui.unit.IntOffset
import androidx.navigation.NavBackStackEntry
import androidx.navigation.NavDestination.Companion.hasRoute
import kotlin.reflect.KClass

/**
 * Passage d'une page à l'autre. Entre deux onglets, la page vient du côté de l'onglet touché ; une page ouverte arrive de
 * la droite et repart par là, pendant que celle du dessous recule. Le geste de retour suit la même animation.
 */
class PageMotion(private val tabs: List<KClass<out Any>>, private val slide: FiniteAnimationSpec<IntOffset>) {
    /** 1 vers la droite, -1 vers la gauche, `null` si l'une des deux pages n'est pas un onglet. */
    private fun side(from: NavBackStackEntry, to: NavBackStackEntry): Int? {
        val start = tabs.indexOfFirst { from.destination.hasRoute(it) }
        val end = tabs.indexOfFirst { to.destination.hasRoute(it) }
        return if (start < 0 || end < 0) null else if (end >= start) 1 else -1
    }

    private fun appear() = fadeIn(tween(FADE_IN, FADE_OUT / 2))

    private fun vanish() = fadeOut(tween(FADE_OUT))

    fun enter(from: NavBackStackEntry, to: NavBackStackEntry): EnterTransition {
        val side = side(from, to) ?: return slideInHorizontally(slide) { it / 3 } + appear()
        return slideInHorizontally(slide) { side * it / 6 } + appear()
    }

    fun exit(from: NavBackStackEntry, to: NavBackStackEntry): ExitTransition {
        val side = side(from, to) ?: return slideOutHorizontally(slide) { -it / 8 } + scaleOut(targetScale = BEHIND) + vanish()
        return slideOutHorizontally(slide) { -side * it / 6 } + vanish()
    }

    fun popEnter(from: NavBackStackEntry, to: NavBackStackEntry): EnterTransition {
        val side = side(from, to) ?: return slideInHorizontally(slide) { -it / 8 } + scaleIn(initialScale = BEHIND) + appear()
        return slideInHorizontally(slide) { side * it / 6 } + appear()
    }

    fun popExit(from: NavBackStackEntry, to: NavBackStackEntry): ExitTransition {
        val side = side(from, to) ?: return slideOutHorizontally(slide) { it / 3 } + scaleOut(targetScale = BEHIND) + vanish()
        return slideOutHorizontally(slide) { -side * it / 6 } + vanish()
    }

    private companion object {
        const val FADE_IN = 260
        const val FADE_OUT = 140

        /** Taille d'une page qui passe derrière une autre. */
        const val BEHIND = 0.94f
    }
}
