import SafariServices
import SwiftUI

struct WebPage: Identifiable {
    let url: URL
    var id: URL { url }
}

extension View {
    /// Les liens de cette page s'ouvrent dans Safari, sans quitter Panel.
    func opensLinks() -> some View { modifier(LinkOpener()) }
}

private struct LinkOpener: ViewModifier {
    @State private var page: WebPage?

    func body(content: Content) -> some View {
        content
            .environment(\.openURL, OpenURLAction { url in
                switch url.scheme?.lowercased() {
                case "http", "https":
                    page = WebPage(url: url)
                    return .handled
                // Autres applications : téléphone, messagerie, plans, code TOTP.
                case "mailto", "tel", "geo", "maps", "otpauth":
                    return .systemAction
                default:
                    return .discarded
                }
            })
            .sheet(item: $page) { SafariView(url: $0.url).ignoresSafeArea() }
    }
}

private struct SafariView: UIViewControllerRepresentable {
    let url: URL

    func makeUIViewController(context: Context) -> SFSafariViewController { SFSafariViewController(url: url) }

    func updateUIViewController(_ controller: SFSafariViewController, context: Context) {}
}

extension AppContainer {
    var privacyURL: URL { URL(string: "\(api.origin)/privacy")! }

    /// Site ouvert dans Safari, déjà connecté au même compte. Google refuse ses pages dans une application : son
    /// rattachement passe par là, comme Panel Admin. Le jeton, à usage unique, reste dans le fragment de l'adresse, qui
    /// n'est jamais envoyé avec la requête.
    func openSignedIn(to page: String? = nil) async throws {
        let token = try await api.post("/api/auth/web-handoff", as: HandoffToken.self).token
        let address = "\(api.origin)/from-app\(page.map { "?to=\($0)" } ?? "")#\(token)"
        if let url = URL(string: address) { await UIApplication.shared.open(url) }
    }
}
