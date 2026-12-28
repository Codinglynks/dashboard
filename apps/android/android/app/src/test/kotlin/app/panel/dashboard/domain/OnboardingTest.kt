package app.panel.dashboard.domain

import app.panel.dashboard.data.model.AuthConfig
import app.panel.dashboard.data.model.GoogleFeatures
import app.panel.dashboard.data.model.GoogleStatus
import app.panel.dashboard.data.model.OnboardingState
import app.panel.dashboard.data.model.OnboardingStep.DONE
import app.panel.dashboard.data.model.OnboardingStep.GOOGLE
import app.panel.dashboard.data.model.OnboardingStep.PREFERENCES
import app.panel.dashboard.data.model.OnboardingStep.SCHOOL
import app.panel.dashboard.data.model.OnboardingStep.TOUR
import app.panel.dashboard.data.model.OnboardingStep.WELCOME
import app.panel.dashboard.data.model.SchoolStatus
import app.panel.dashboard.data.repo.Integrations
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Mêmes cas que packages/shared/src/onboarding.test.ts et apps/web/src/panel/native/native.test.ts. */
class OnboardingTest {
    private val full = Integrations(AuthConfig(edServerEnabled = true), google = GoogleStatus(enabled = true, gmailEnabled = true))
    private val pending = OnboardingState("pending")

    @Test
    fun stepsWithoutPurposeAreRemoved() {
        assertEquals(listOf(WELCOME, SCHOOL, GOOGLE, PREFERENCES, TOUR, DONE), visibleSteps(full))
        assertEquals(listOf(WELCOME, PREFERENCES, TOUR, DONE), visibleSteps(Integrations()))
    }

    @Test
    fun hiddenStepFallsForward() {
        val visible = visibleSteps(Integrations())
        assertEquals(WELCOME, resolveStep(null, visible))
        assertEquals(PREFERENCES, resolveStep(GOOGLE, visible))
        assertEquals(PREFERENCES, nextStep(visible, WELCOME))
        assertEquals(WELCOME, previousStep(visible, PREFERENCES))
        assertNull(nextStep(visible, DONE))
        assertNull(previousStep(visible, WELCOME))
    }

    @Test
    fun skippedStepComesBackWhenDone() {
        val skipped = reduceOnboarding(pending, OnboardingAction.Skip(SCHOOL, GOOGLE))
        assertEquals(listOf(SCHOOL), skipped.skipped)
        assertEquals(StepStatus.SKIPPED, stepStatus(SCHOOL, skipped, full))
        val advanced = reduceOnboarding(skipped, OnboardingAction.Advance(SCHOOL, GOOGLE))
        assertTrue(advanced.skipped.isEmpty())
        val linked = full.copy(ecoleDirecte = SchoolStatus(linked = true))
        assertEquals(StepStatus.DONE, stepStatus(SCHOOL, skipped, linked))
    }

    @Test
    fun finishedAssistantOnlyRestarts() {
        val done = reduceOnboarding(pending, OnboardingAction.Complete)
        assertFalse(done.isPending)
        assertEquals(done, reduceOnboarding(done, OnboardingAction.GoTo(SCHOOL)))
        assertEquals(pending, reduceOnboarding(done, OnboardingAction.Restart))
    }

    @Test
    fun googleIsPartialWithOneService() {
        val one = full.copy(google = full.google.copy(features = GoogleFeatures(calendar = true)))
        assertEquals(StepStatus.PARTIAL, stepStatus(GOOGLE, pending, one))
        val calendarOnly = one.copy(google = one.google.copy(gmailEnabled = false))
        assertEquals(StepStatus.DONE, stepStatus(GOOGLE, pending, calendarOnly))
    }

    @Test
    fun releaseNotesWaitForTheInstalledVersion() {
        assertTrue(includesRelease("1.2.0", "1.2.0"))
        assertTrue(includesRelease("1.10.0", "1.9.3"))
        assertTrue(includesRelease("1.2.0+abcdef0", "1.2.0"))
        assertFalse(includesRelease("1.2.0", "1.2.1"))
        assertFalse(includesRelease("1.2.1-nightly.abcdef0", "1.2.1"))
        assertFalse(includesRelease("dev", "1.2.1"))
    }
}
