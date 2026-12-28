import UserNotifications

/// Reçoit chaque alerte avant son affichage. iOS montre toujours quelque chose : sans déchiffrement possible, le texte
/// neutre envoyé par l'API reste affiché.
nonisolated final class NotificationService: UNNotificationServiceExtension {
    override func didReceive(
        _ request: UNNotificationRequest,
        withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
    ) {
        contentHandler(request.content)
    }
}
