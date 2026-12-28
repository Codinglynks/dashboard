import Testing
@testable import Panel

struct MailTests {
    private let inbox = MailLabel(id: gmailInbox, name: "Boite", kind: "inbox")

    @Test func deplacerUneConversationLaRetireDeSonDossierSaufEnvoyesEtArchives() {
        #expect(moveChange(inbox, "L1") == LabelChange(add: ["L1"], remove: [gmailInbox]))
        let sent = MailLabel(id: "SENT", name: "Envoyes", kind: "sent")
        #expect(moveChange(sent, "L1") == LabelChange(add: ["L1"]))
        #expect(moveChange(inbox, gmailInbox) == LabelChange(add: [gmailInbox]))
        #expect(moveChange(nil, "L1") == LabelChange(add: ["L1"]))
    }

    @Test func uneReponseNEstAnnonceeQuUneFois() {
        #expect(replySubject("Sortie") == "Re: Sortie")
        #expect(replySubject("RE : Sortie") == "RE : Sortie")
        #expect(replySubject(nil) == "Re:")
    }

    @Test func laPremiereAdresseDUnEnTeteEstTrouvee() {
        #expect(firstAddress("Lucie <lucie@example.com>, b@example.com") == "lucie@example.com")
        #expect(firstAddress(nil) == nil)
    }

    @Test func lesDestinatairesSeCherchentSansAccents() {
        let list = [
            Recipient(type: "P", id: 1, name: "Mme Bernard", detail: "Math\u{E9}matiques"),
            Recipient(type: "P", id: 2, name: "M. Fontaine"),
        ]
        #expect(filterRecipients(list, " mathem") == [list[0]])
        #expect(filterRecipients(list, "") == list)
    }

    @Test func lesInitialesIgnorentLaCivilite() {
        #expect(initials("M. Fontaine") == "F")
        #expect(initials("Lucie Dupre") == "LD")
        #expect(initials("42").isEmpty)
    }

    @Test func seulsLesMailsMisEnPageGardentLaLeur() {
        #expect(isPlainMail(#"<p>Bonjour <strong>Alex</strong>, <a href="https://x.test">lien</a></p>"#))
        #expect(!isPlainMail("<table><tr><td>Promo</td></tr></table>"))
        #expect(!isPlainMail(#"<p style="margin:0">Bonjour</p>"#))
    }
}
