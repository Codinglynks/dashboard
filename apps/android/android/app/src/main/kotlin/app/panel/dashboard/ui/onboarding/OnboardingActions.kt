package app.panel.dashboard.ui.onboarding

import app.panel.dashboard.AppContainer
import app.panel.dashboard.data.model.OnboardingState
import app.panel.dashboard.domain.OnboardingAction
import app.panel.dashboard.domain.reduceOnboarding

/** Appliquée tout de suite, puis confirmée par l'API ; en cas d'échec, l'assistant revient où il en était. */
suspend fun AppContainer.sendOnboarding(action: OnboardingAction) {
    val previous = session.user?.onboarding ?: return
    session.updateUser { it.copy(onboarding = reduceOnboarding(previous, action)) }
    var saved = previous
    try {
        saved = api.patch<OnboardingState>("/api/onboarding", action.body())
    } finally {
        session.updateUser { it.copy(onboarding = saved) }
    }
}
