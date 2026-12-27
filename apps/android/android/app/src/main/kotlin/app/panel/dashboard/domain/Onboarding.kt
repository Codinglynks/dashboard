package app.panel.dashboard.domain

import app.panel.dashboard.data.model.OnboardingState
import app.panel.dashboard.data.model.OnboardingStep
import app.panel.dashboard.data.repo.Integrations
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/* Assistant de première connexion, porté de packages/shared/src/onboarding.ts. */

enum class StepStatus { DONE, PARTIAL, SKIPPED, TODO }

sealed interface OnboardingAction {
    /** Retour en arrière : ne change pas les étapes passées. */
    data class GoTo(val step: OnboardingStep) : OnboardingAction
    data class Advance(val from: OnboardingStep, val to: OnboardingStep) : OnboardingAction
    data class Skip(val from: OnboardingStep, val to: OnboardingStep) : OnboardingAction
    data object Complete : OnboardingAction
    data object Dismiss : OnboardingAction
    data object Restart : OnboardingAction

    fun body(): JsonObject = buildJsonObject {
        when (val action = this@OnboardingAction) {
            is GoTo -> {
                put("type", "goto")
                put("step", action.step.id)
            }
            is Advance -> {
                put("type", "advance")
                put("from", action.from.id)
                put("to", action.to.id)
            }
            is Skip -> {
                put("type", "skip")
                put("from", action.from.id)
                put("to", action.to.id)
            }
            Complete -> put("type", "complete")
            Dismiss -> put("type", "dismiss")
            Restart -> put("type", "restart")
        }
    }
}

/** Même transition que l'API, appliquée sans attendre sa réponse. */
fun reduceOnboarding(state: OnboardingState, action: OnboardingAction): OnboardingState {
    if (action == OnboardingAction.Restart) return OnboardingState("pending")
    if (!state.isPending) return state
    return when (action) {
        is OnboardingAction.GoTo -> state.copy(step = action.step)
        is OnboardingAction.Advance -> state.copy(step = action.to, skipped = state.skipped - action.from)
        is OnboardingAction.Skip -> state.copy(step = action.to, skipped = (state.skipped + action.from).distinct().sorted())
        OnboardingAction.Complete -> state.copy(status = "completed", step = OnboardingStep.DONE)
        OnboardingAction.Dismiss -> state.copy(status = "dismissed")
        OnboardingAction.Restart -> state
    }
}

/** Une étape sans objet sur cette instance est retirée. */
fun visibleSteps(linked: Integrations): List<OnboardingStep> = OnboardingStep.entries.filter { step ->
    when (step) {
        OnboardingStep.SCHOOL ->
            linked.config.edServerEnabled || linked.ecoleDirecte.linked || linked.config.pronoteEnabled || linked.pronote.linked
        OnboardingStep.GOOGLE -> linked.google.enabled
        else -> true
    }
}

/** L'étape atteinte, ou la première visible qui la suit. */
fun resolveStep(step: OnboardingStep?, visible: List<OnboardingStep>): OnboardingStep =
    if (step == null) visible.first() else visible.find { it >= step } ?: visible.last()

fun nextStep(visible: List<OnboardingStep>, current: OnboardingStep) = visible.find { it > current }

fun previousStep(visible: List<OnboardingStep>, current: OnboardingStep) = visible.findLast { it < current }

fun stepStatus(step: OnboardingStep, state: OnboardingState, linked: Integrations, visible: List<OnboardingStep> = visibleSteps(linked)): StepStatus {
    val google = linked.google
    when (step) {
        OnboardingStep.SCHOOL -> if (linked.ecoleDirecte.linked || linked.pronote.linked) return StepStatus.DONE
        OnboardingStep.GOOGLE -> {
            if (google.features.calendar && (google.features.gmail || !google.gmailEnabled)) return StepStatus.DONE
            if (google.features.calendar || google.features.gmail) return StepStatus.PARTIAL
        }
        else -> Unit
    }
    return when {
        step in state.skipped -> StepStatus.SKIPPED
        step < resolveStep(state.step, visible) -> StepStatus.DONE
        else -> StepStatus.TODO
    }
}
