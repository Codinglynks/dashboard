import Foundation

/// Règles du service worker du site (`apps/web/sw/policy.ts`), à garder identiques.
enum OfflinePolicy {
    /// Délai au-delà duquel une lecture est servie depuis la copie enregistrée.
    static let timeout = Duration.seconds(10)

    static func isStorable(_ path: String) -> Bool {
        let bare = String(path.prefix { $0 != "?" })
        let exact = [
            "/api/auth/csrf", "/api/app/release", "/api/gmail/image", "/api/ai", "/api/revision/availability", "/api/push",
            // Photo de profil : lue comme une image, pas comme une donnée.
            "/api/account/avatar",
        ]
        if exact.contains(bare) { return false }
        // Corps des mails, pièces jointes et images : lus à la demande, jamais gardés sur l'appareil.
        let opened = ["/api/gmail/threads/", "/api/gmail/messages/"]
        if opened.contains(where: { bare.hasPrefix($0) && bare.count > $0.count }) { return false }
        let folders = [
            "/api/ecoledirecte/files/", "/api/pronote/files/", "/api/ai/", "/api/admin/", "/api/auth/invitation/",
        ]
        return !folders.contains(where: bare.hasPrefix)
    }

    /// Pas de réseau ou serveur en panne : la copie enregistrée est préférable.
    static func shouldFallBack(_ status: Int) -> Bool { status == 0 || status >= 500 }
}
