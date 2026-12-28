import UIKit
import WebKit

/// Imprime un mail ou un message depuis une page verrouillée, gardée hors écran jusqu'à la fin de l'impression.
@MainActor
final class MailPrinter {
    private static var current: MailPrinter?

    private let navigation: LockedNavigation
    private let web: WKWebView

    static func print(_ html: String, title: String, _ container: AppContainer) {
        current = MailPrinter(html, title, container)
    }

    private init(_ html: String, _ title: String, _ container: AppContainer) {
        let navigation = LockedNavigation()
        let web = LockedPage.view(container.api, navigation)
        self.navigation = navigation
        self.web = web
        web.frame = CGRect(x: 0, y: 0, width: 595, height: 842)
        navigation.onFinish = { [weak self] in self?.present(title) }
        navigation.onCrash = { MailPrinter.current = nil }
        LockedPage.load(html, in: web)
    }

    private func present(_ title: String) {
        let printing = UIPrintInteractionController.shared
        let info = UIPrintInfo(dictionary: [:])
        info.jobName = title
        info.outputType = .general
        printing.printInfo = info
        printing.printFormatter = web.viewPrintFormatter()
        printing.present(animated: true) { _, _, _ in
            Task { @MainActor in MailPrinter.current = nil }
        }
    }
}
