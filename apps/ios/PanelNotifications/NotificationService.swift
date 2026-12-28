import UserNotifications

/// Déchiffre chaque alerte avant son affichage. iOS montre toujours quelque chose : illisible, ou reçue après la
/// déconnexion, elle garde le texte neutre envoyé par l'API.
final class NotificationService: UNNotificationServiceExtension {
    override func didReceive(
        _ request: UNNotificationRequest,
        withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
    ) {
        guard let payload = request.content.userInfo["payload"] as? String,
              let keys = PushStore().keys,
              let json = try? PushCrypto.decrypt(payload, keys),
              let message = PushMessage.parse(json),
              let content = request.content.mutableCopy() as? UNMutableNotificationContent
        else { return contentHandler(request.content) }
        content.title = message.title
        content.body = message.body
        content.userInfo = message.userInfo
        guard let tag = message.tag else { return contentHandler(content) }

        // Une alerte remplace la précédente de même `tag`. L'API ne le donne pas à Apple : il est dans le contenu chiffré.
        // Appelé une seule fois, et plus rien d'autre n'utilise ces deux valeurs.
        nonisolated(unsafe) let show = contentHandler
        nonisolated(unsafe) let result = content
        let center = UNUserNotificationCenter.current()
        center.getDeliveredNotifications { delivered in
            let replaced = delivered.map(\.request).filter { $0.content.userInfo[PushMessage.tagKey] as? String == tag }
            center.removeDeliveredNotifications(withIdentifiers: replaced.map(\.identifier))
            show(result)
        }
    }
}
