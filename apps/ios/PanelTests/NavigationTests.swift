import Testing
@testable import Panel

struct NavigationTests {
    private let school = Integrations(
        ecoleDirecte: SchoolStatus(linked: true), google: GoogleStatus(enabled: true, gmailEnabled: true)
    )
    private let alone = Integrations(google: GoogleStatus(enabled: true, gmailEnabled: true))

    @Test("les onglets suivent les comptes reliés")
    func tabs() {
        #expect(school.tabs == [.home, .notebook, .agenda, .grades, .more])
        #expect(alone.tabs == [.home, .notebook, .agenda, .mail, .more])
        #expect(Integrations().tabs == [.home, .notebook, .agenda, .more])
    }

    @Test("une notification ouvre sa page")
    func notifications() {
        #expect(destination("/app/-/grades", school) == Destination(tab: .grades))
        #expect(destination("/app/-/homeworks", school) == Destination(tab: .notebook))
        #expect(destination("/app/-/gmail", school) == Destination(tab: .more, path: [.gmail]))
        #expect(destination("/app/-/gmail", alone) == Destination(tab: .mail))
        #expect(
            destination("/app/-/settings/notifications", school)
                == Destination(tab: .more, path: [.settings, .settingsSection("notifications")])
        )
        // Page sans école : l'accueil, qui propose de la rattacher.
        #expect(destination("/app/-/grades", alone) == Destination(tab: .home))
        for url in ["", "/", "/app", "/app/-/inconnue", "https://exemple.fr/app/-/grades"] {
            #expect(destination(url, school) == nil)
        }
    }

    @Test("la page d'accueil choisie ne s'ouvre que si elle est disponible")
    func home() {
        #expect(homeDestination("agenda", alone) == Destination(tab: .agenda))
        #expect(homeDestination("grades", school) == Destination(tab: .grades))
        #expect(homeDestination("grades", alone) == Destination(tab: .home))
        #expect(homeDestination("gmail", alone) == Destination(tab: .home))
        #expect(homeDestination("", school) == Destination(tab: .home))
    }

    @Test("lit le jeton d'un lien d'invitation")
    func invitation() {
        let token = "abcDEF123_-abcDEF"
        for text in [token, " https://panel.exemple/invite/\(token) ", "https://panel.exemple/invite/\(token)/?a=1#b"] {
            #expect(invitationToken(text) == token)
        }
        for text in ["", "court", "https://panel.exemple/", "https://panel.exemple/invite/../x"] {
            #expect(invitationToken(text) == nil)
        }
    }
}
