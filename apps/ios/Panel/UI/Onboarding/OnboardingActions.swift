import Foundation

extension AppContainer {
    /// Appliquée tout de suite, puis confirmée par l'API ; en cas d'échec, l'assistant revient où il en était.
    func sendOnboarding(_ action: OnboardingAction) async throws {
        guard let previous = session.user?.onboarding else { return }
        session.updateUser { $0.onboarding = reduceOnboarding(previous, action) }
        do {
            let saved: OnboardingState = try await api.patch("/api/onboarding", action.body)
            session.updateUser { $0.onboarding = saved }
        } catch {
            session.updateUser { $0.onboarding = previous }
            throw error
        }
    }
}
