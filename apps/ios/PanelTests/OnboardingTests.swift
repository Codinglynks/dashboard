import Testing
@testable import Panel

/// Mêmes cas que packages/shared/src/onboarding.test.ts et apps/web/src/panel/native/native.test.ts.
struct OnboardingTests {
    private let full = Integrations(
        config: AuthConfig(edServerEnabled: true),
        google: GoogleStatus(enabled: true, gmailEnabled: true)
    )
    private let pending = OnboardingState(status: "pending")

    @Test func lesEtapesSansObjetSontRetirees() {
        #expect(visibleSteps(full) == [.welcome, .school, .google, .preferences, .tour, .done])
        #expect(visibleSteps(Integrations()) == [.welcome, .preferences, .tour, .done])
    }

    @Test func uneEtapeMasqueePasseALaSuivante() {
        let visible = visibleSteps(Integrations())
        #expect(resolveStep(nil, visible) == .welcome)
        #expect(resolveStep(.google, visible) == .preferences)
        #expect(nextStep(visible, .welcome) == .preferences)
        #expect(previousStep(visible, .preferences) == .welcome)
        #expect(nextStep(visible, .done) == nil)
        #expect(previousStep(visible, .welcome) == nil)
    }

    @Test func uneEtapePasseeRevientUneFoisFaite() {
        let skipped = reduceOnboarding(pending, .skip(from: .school, to: .google))
        #expect(skipped.skipped == [.school])
        #expect(stepStatus(.school, skipped, full) == .skipped)
        let advanced = reduceOnboarding(skipped, .advance(from: .school, to: .google))
        #expect(advanced.skipped.isEmpty)
        var linked = full
        linked.ecoleDirecte = SchoolStatus(linked: true)
        #expect(stepStatus(.school, skipped, linked) == .done)
    }

    @Test func lAssistantTermineNeFaitQueRecommencer() {
        let done = reduceOnboarding(pending, .complete)
        #expect(!done.isPending)
        #expect(reduceOnboarding(done, .goTo(.school)) == done)
        #expect(reduceOnboarding(done, .restart) == pending)
    }

    @Test func googleEstPartielAvecUnSeulService() {
        var one = full
        one.google.features = GoogleFeatures(calendar: true)
        #expect(stepStatus(.google, pending, one) == .partial)
        one.google.gmailEnabled = false
        #expect(stepStatus(.google, pending, one) == .done)
    }

    @Test func lesNotesDeVersionAttendentLaVersionInstallee() {
        #expect(includesRelease("1.2.0", "1.2.0"))
        #expect(includesRelease("1.10.0", "1.9.3"))
        #expect(includesRelease("1.2.0+abcdef0", "1.2.0"))
        #expect(!includesRelease("1.2.0", "1.2.1"))
        #expect(!includesRelease("1.2.1-nightly.abcdef0", "1.2.1"))
        #expect(!includesRelease("dev", "1.2.1"))
    }
}
