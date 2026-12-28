import SwiftUI
import WebKit

/// Corps d'un mail : texte natif, ou vue verrouillée s'il a sa propre mise en page.
struct MailHtml: View {
    let html: String

    init(_ html: String) {
        self.html = html
    }

    var body: some View {
        if isPlainMail(html) {
            Text(HtmlText.parse(html.replacingOccurrences(of: unreadableParts, with: "", options: .regularExpression)))
                .textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            StyledMail(html: html)
        }
    }
}

/// Ce qui n'est pas du texte à lire.
private let unreadableParts = #"(?is)<(script|style|head|title)\b.*?</\1\s*>|<!--.*?-->"#

/// Les mails mis en page prévoient un fond blanc : il est gardé en thème sombre, sans quoi leurs couleurs seraient
/// illisibles.
private struct StyledMail: View {
    @Environment(AppContainer.self) private var container
    @Environment(\.openURL) private var openURL
    @State private var height: CGFloat?
    @State private var hasFailed = false
    let html: String

    var body: some View {
        if hasFailed {
            Notice("Ce mail n’a pas pu être affiché. Vous pouvez l’ouvrir dans Gmail.")
        } else {
            LockedMail(
                html: html, api: container.api, onHeight: { height = $0 }, onLink: { openURL($0) },
                onFailure: { hasFailed = true }
            )
            .frame(height: height ?? 120)
            .overlay { if height == nil { ProgressView().accessibilityLabel("Chargement") } }
            .padding(8)
            .background(.white, in: .rect(cornerRadius: 16))
            .environment(\.colorScheme, .light)
        }
    }
}

private struct LockedMail: UIViewRepresentable {
    let html: String
    let api: PanelApi
    let onHeight: (CGFloat) -> Void
    let onLink: (URL) -> Void
    let onFailure: () -> Void

    // Le contenu d'un mail ne change pas : la page est lue une seule fois.
    func makeUIView(context: Context) -> MailPageView {
        let page = MailPageView(html, api)
        connect(page)
        return page
    }

    func updateUIView(_ page: MailPageView, context: Context) {
        connect(page)
    }

    private func connect(_ page: MailPageView) {
        page.onHeight = onHeight
        page.onFailure = onFailure
        page.navigation.onLink = onLink
    }
}

/// Page verrouillée, de la hauteur de son contenu : c'est la page de lecture qui défile.
private final class MailPageView: UIView, UIScrollViewDelegate {
    let navigation: LockedNavigation
    var onHeight: (CGFloat) -> Void = { _ in }
    var onFailure: () -> Void = {}

    private let html: String
    private let web: WKWebView
    private var observation: NSKeyValueObservation?
    private var isZoomed = false
    private var crashes = 0

    init(_ html: String, _ api: PanelApi) {
        let navigation = LockedNavigation()
        self.html = html
        self.navigation = navigation
        web = LockedPage.view(api, navigation)
        super.init(frame: .zero)
        addSubview(web)
        web.scrollView.delegate = self
        web.scrollView.isScrollEnabled = false
        web.scrollView.bounces = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        observation = web.scrollView.observe(\.contentSize) { [weak self] _, _ in
            Task { @MainActor [weak self] in self?.measure() }
        }
        navigation.onFinish = { [weak self] in self?.measure(isLoaded: true) }
        navigation.onCrash = { [weak self] in self?.recover() }
        LockedPage.load(html, in: web)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("Vue créée par le code seulement")
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        guard web.frame.width != bounds.width else { return }
        if isZoomed {
            isZoomed = false
            web.scrollView.zoomScale = web.scrollView.minimumZoomScale
        }
        // Une page n'est jamais moins haute que sa vue : à chaque largeur, la mesure repart d'une vue d'un point.
        web.frame = CGRect(x: 0, y: 0, width: bounds.width, height: 1)
    }

    private func measure(isLoaded: Bool = false) {
        let scroll = web.scrollView
        let size = scroll.contentSize
        guard !isZoomed, bounds.width > 0, isLoaded || size.height > 1 else { return }
        // Un contenu réglé sur la hauteur de sa fenêtre grandirait sans fin.
        let height = min(size.height, 200_000)
        web.frame = CGRect(x: 0, y: 0, width: bounds.width, height: height)
        // Trop large même réduit : le reste se voit en faisant glisser le mail.
        scroll.isScrollEnabled = size.width > bounds.width + 1
        onHeight(height)
    }

    /// Le système peut arrêter une page pour libérer de la mémoire : elle est relue une fois.
    private func recover() {
        crashes += 1
        if crashes > 1 { onFailure() } else { LockedPage.load(html, in: web) }
    }

    // MARK: - Agrandissement

    func scrollViewWillBeginZooming(_ scrollView: UIScrollView, with view: UIView?) {
        isZoomed = true
    }

    /// Agrandi, un mail se parcourt dans son cadre.
    func scrollViewDidEndZooming(_ scrollView: UIScrollView, with view: UIView?, atScale scale: CGFloat) {
        isZoomed = scale > scrollView.minimumZoomScale * 1.01
        if isZoomed { scrollView.isScrollEnabled = true } else { measure() }
    }
}

/// Contenu écrit par un inconnu : ni script, ni stockage, ni requête en dehors des images relayées par Panel.
@MainActor
enum LockedPage {
    private static let blockNetwork = #"[{"trigger":{"url-filter":"^http"},"action":{"type":"block"}}]"#
    private static var rules: WKContentRuleList?

    /// `navigation` n'est pas retenue par la vue.
    static func view(_ api: PanelApi, _ navigation: LockedNavigation) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.defaultWebpagePreferences.allowsContentJavaScript = false
        configuration.websiteDataStore = .nonPersistent()
        configuration.setURLSchemeHandler(MailImages(api), forURLScheme: MailImages.scheme)
        let web = WKWebView(frame: CGRect(x: 0, y: 0, width: 0, height: 1), configuration: configuration)
        web.navigationDelegate = navigation
        web.allowsLinkPreview = false
        web.overrideUserInterfaceStyle = .light
        return web
    }

    static func load(_ html: String, in web: WKWebView) {
        if let rules { return show(html, in: web, rules) }
        WKContentRuleListStore.default().compileContentRuleList(
            forIdentifier: "mail", encodedContentRuleList: blockNetwork
        ) { list, _ in
            Self.rules = list
            Self.show(html, in: web, list)
        }
    }

    private static func show(_ html: String, in web: WKWebView, _ rules: WKContentRuleList?) {
        if let rules { web.configuration.userContentController.add(rules) }
        web.loadHTMLString(document(html), baseURL: nil)
    }

    private static func document(_ html: String) -> String {
        // Préconnexion, redirection et échelle fixe : ces balises échappent aux règles de la page.
        let content = html.replacingOccurrences(
            of: #"<(link|meta|base)\b[^>]*>"#, with: "", options: [.regularExpression, .caseInsensitive]
        )
        let images = "img-src \(MailImages.scheme): data:"
        let policy = "default-src 'none'; \(images); style-src 'unsafe-inline'; form-action 'none'"
        return """
        <!doctype html><html lang="fr"><head><meta charset="utf-8">
        <meta http-equiv="Content-Security-Policy" content="\(policy)">
        <base href="\(MailImages.scheme)://\(MailImages.host)/">
        <meta name="viewport" content="width=device-width">
        <style>body{margin:0;font:-apple-system-body;overflow-wrap:anywhere}img{max-width:100%;height:auto}
        table{max-width:100%}</style></head><body>\(content)</body></html>
        """
    }
}

/// La page ne mène nulle part : un lien touché s'ouvre dans le navigateur.
@MainActor
final class LockedNavigation: NSObject, WKNavigationDelegate {
    var onLink: (URL) -> Void = { _ in }
    var onFinish: () -> Void = {}
    var onCrash: () -> Void = {}

    func webView(
        _ webView: WKWebView,
        decidePolicyFor action: WKNavigationAction,
        decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void
    ) {
        let url = action.request.url
        // Le mail lui-même arrive comme « about:blank ».
        let isMail = action.navigationType == .other && url?.scheme == "about"
        decisionHandler(isMail ? .allow : .cancel)
        if action.navigationType == .linkActivated, let url { onLink(url) }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        onFinish()
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        onCrash()
    }
}

/// Seules les images relayées par Panel sont lues, avec la session de l'application.
@MainActor
final class MailImages: NSObject, WKURLSchemeHandler {
    static let scheme = "panel-mail"
    static let host = "images"

    private let api: PanelApi
    private var running: [ObjectIdentifier: Task<Void, Never>] = [:]

    init(_ api: PanelApi) {
        self.api = api
    }

    func webView(_ webView: WKWebView, start task: any WKURLSchemeTask) {
        let id = ObjectIdentifier(task)
        running[id] = Task {
            let answer = await read(task.request.url)
            // Arrêtée entre-temps, la demande ne doit plus recevoir de réponse : WebKit fermerait l'application.
            guard running.removeValue(forKey: id) != nil else { return }
            if let answer {
                task.didReceive(answer.response)
                task.didReceive(answer.data)
                task.didFinish()
            } else {
                task.didFailWithError(URLError(.resourceUnavailable))
            }
        }
    }

    func webView(_ webView: WKWebView, stop task: any WKURLSchemeTask) {
        running.removeValue(forKey: ObjectIdentifier(task))?.cancel()
    }

    private func read(_ url: URL?) async -> (response: URLResponse, data: Data)? {
        guard let url, url.host() == Self.host else { return nil }
        let path = url.path(percentEncoded: true)
        let attachment = #"^/api/gmail/messages/[^/]+/attachments/[^/]+$"#
        let isAttachment = path.range(of: attachment, options: .regularExpression) != nil
        guard isAttachment || path == "/api/gmail/image" else { return nil }
        let parameters = url.query(percentEncoded: true).map { "?\($0)" } ?? ""
        guard let file = try? await api.file(path + parameters) else { return nil }
        let type = file.type.prefix { $0 != ";" }.trimmed
        guard type.hasPrefix("image/") else { return nil }
        let response = URLResponse(
            url: url, mimeType: type, expectedContentLength: file.data.count, textEncodingName: nil
        )
        return (response, file.data)
    }
}
