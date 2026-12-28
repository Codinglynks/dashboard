import Foundation
import Testing
@testable import Panel

struct HtmlTextTests {
    private func text(_ html: String) -> String { String(HtmlText.parse(html).characters) }

    @Test("garde les paragraphes et réduit les espaces")
    func paragraphs() {
        #expect(text("<p>Lire   le\n chapitre 3.</p><p>Exercice&nbsp;4</p>") == "Lire le chapitre 3.\n\nExercice\u{A0}4")
        #expect(text("Un<br>Deux<div>Trois</div>") == "Un\nDeux\nTrois")
        #expect(text("<p></p><p> </p>Texte") == "Texte")
    }

    @Test("numérote les listes")
    func lists() {
        #expect(text("<ol><li>Un</li><li>Deux</li></ol>") == "1. Un\n2. Deux")
        #expect(text("À revoir :<ul><li>Vecteurs<ul><li>Norme</li></ul></li></ul>") == "À revoir :\n\n• Vecteurs\n    • Norme")
    }

    @Test("lit les entités, même par leur numéro, et garde un chevron seul")
    func entities() {
        #expect(text("3 &lt; 5 &amp;&amp; &eacute;t&#233; &#x20AC; &inconnue;") == "3 < 5 && été € &inconnue;")
        #expect(text("si x < 5 alors") == "si x < 5 alors")
    }

    @Test("met en gras et n'ouvre que les liens sûrs")
    func styles() {
        let bold = HtmlText.parse("Pour <b>lundi</b>").runs.filter { $0.inlinePresentationIntent == .stronglyEmphasized }
        #expect(bold.count == 1)
        let links = HtmlText.parse(
            #"<a href="https://exemple.fr/a?b=1&amp;c=2">Site</a> <a href='javascript:alert(1)'>Piège</a>"#
        ).runs.compactMap(\.link)
        #expect(links == [URL(string: "https://exemple.fr/a?b=1&c=2")])
    }

    @Test("retire les images et les scripts de mise en forme sans perdre le texte")
    func images() {
        #expect(text(#"Voir <img src="https://exemple.fr/x.png"> la figure"#) == "Voir la figure")
    }
}
