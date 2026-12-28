/* Assistant de première connexion, porté de packages/shared/src/onboarding.ts. */

enum StepStatus: Equatable, Sendable {
    case done, partial, skipped, todo
}

enum OnboardingAction: Equatable, Sendable {
    /// Retour en arrière : ne change pas les étapes passées.
    case goTo(OnboardingStep)
    case advance(from: OnboardingStep, to: OnboardingStep)
    case skip(from: OnboardingStep, to: OnboardingStep)
    case complete, dismiss, restart

    var body: JSON {
        switch self {
        case .goTo(let step):
            ["type": "goto", "step": .string(step.rawValue)]
        case .advance(let from, let to):
            ["type": "advance", "from": .string(from.rawValue), "to": .string(to.rawValue)]
        case .skip(let from, let to):
            ["type": "skip", "from": .string(from.rawValue), "to": .string(to.rawValue)]
        case .complete: ["type": "complete"]
        case .dismiss: ["type": "dismiss"]
        case .restart: ["type": "restart"]
        }
    }
}

/// Les étapes se suivent dans l'ordre de leur déclaration.
extension OnboardingStep: Comparable {
    private var position: Int { Self.allCases.firstIndex(of: self) ?? 0 }

    static func < (left: OnboardingStep, right: OnboardingStep) -> Bool { left.position < right.position }
}

/// Même transition que l'API, appliquée sans attendre sa réponse.
func reduceOnboarding(_ state: OnboardingState, _ action: OnboardingAction) -> OnboardingState {
    if action == .restart { return OnboardingState(status: "pending") }
    if !state.isPending { return state }
    var next = state
    switch action {
    case .goTo(let step):
        next.step = step
    case .advance(let from, let to):
        next.step = to
        next.skipped.removeAll { $0 == from }
    case .skip(let from, let to):
        next.step = to
        next.skipped = Set(state.skipped + [from]).sorted()
    case .complete:
        next.status = "completed"
        next.step = .done
    case .dismiss:
        next.status = "dismissed"
    case .restart:
        break
    }
    return next
}

/// Une étape sans objet sur cette instance est retirée.
func visibleSteps(_ linked: Integrations) -> [OnboardingStep] {
    let ecoleDirecte = linked.config.edServerEnabled || linked.ecoleDirecte.linked
    let pronote = linked.config.pronoteEnabled || linked.pronote.linked
    return OnboardingStep.allCases.filter { step in
        switch step {
        case .school: ecoleDirecte || pronote
        case .google: linked.google.enabled
        default: true
        }
    }
}

/// L'étape atteinte, ou la première visible qui la suit.
func resolveStep(_ step: OnboardingStep?, _ visible: [OnboardingStep]) -> OnboardingStep {
    guard let step else { return visible[0] }
    return visible.first { $0 >= step } ?? visible[visible.count - 1]
}

func nextStep(_ visible: [OnboardingStep], _ current: OnboardingStep) -> OnboardingStep? {
    visible.first { $0 > current }
}

func previousStep(_ visible: [OnboardingStep], _ current: OnboardingStep) -> OnboardingStep? {
    visible.last { $0 < current }
}

/// `visible` : `visibleSteps(linked)` d'office.
func stepStatus(
    _ step: OnboardingStep,
    _ state: OnboardingState,
    _ linked: Integrations,
    visible: [OnboardingStep]? = nil
) -> StepStatus {
    let google = linked.google
    switch step {
    case .school:
        if linked.ecoleDirecte.linked || linked.pronote.linked { return .done }
    case .google:
        if google.features.calendar, google.features.gmail || !google.gmailEnabled { return .done }
        if google.features.calendar || google.features.gmail { return .partial }
    default:
        break
    }
    if state.skipped.contains(step) { return .skipped }
    return step < resolveStep(state.step, visible ?? visibleSteps(linked)) ? .done : .todo
}
