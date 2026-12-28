import UIKit
import UserNotifications

/// Demande à Apple l'adresse de cet appareil. La réponse arrive par [AppDelegate].
@MainActor
final class PushRegistration {
    static let shared = PushRegistration()

    private struct NoAnswer: Error {}

    private var waiting: [CheckedContinuation<String, any Error>] = []

    func token() async throws -> String {
        // Sans réseau, iOS ne répond pas : l'interrupteur resterait bloqué.
        let limit = Task {
            try await Task.sleep(for: .seconds(15))
            finish(.failure(NoAnswer()))
        }
        defer { limit.cancel() }
        return try await withCheckedThrowingContinuation { continuation in
            waiting.append(continuation)
            UIApplication.shared.registerForRemoteNotifications()
        }
    }

    func finish(_ result: Result<String, any Error>) {
        let answered = waiting
        waiting = []
        for continuation in answered { continuation.resume(with: result) }
    }
}

/// Seulement ce que SwiftUI ne propose pas : l'adresse de l'appareil et l'ouverture d'une notification.
final class AppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        PushRegistration.shared.finish(.success(deviceToken.map { String(format: "%02x", $0) }.joined()))
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: any Error) {
        PushRegistration.shared.finish(.failure(error))
    }

    /// Affichée aussi quand l'application est ouverte.
    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        completionHandler([.banner, .list, .sound])
    }

    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping () -> Void
    ) {
        let url = response.notification.request.content.userInfo[PushMessage.urlKey] as? String
        // iOS appelle cette méthode sur le fil principal.
        MainActor.assumeIsolated { PageRequest.shared.url = url }
        completionHandler()
    }
}
