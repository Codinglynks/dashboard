// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
// Filtre appliqué à tout le HTML des messages et du cahier de texte (EncodedHTMLDiv d'EDP → clearHTML).
import { sanitizeHTML } from '../src/vendor/edp/utils/html';
import '../src/edp/sanitizer';

describe('assainissement du HTML (DOMPurify)', () => {
  it('retire les scripts et gestionnaires d’événements', () => {
    const out = sanitizeHTML(
      '<p onclick="alert(1)">Bonjour<script>alert(2)</script><img src=x onerror="alert(3)"></p>',
    );
    expect(out).not.toMatch(/script|onclick|onerror|alert/);
    expect(out).toContain('Bonjour');
  });

  it('retire les ressources externes (pixels de suivi, images, styles distants)', () => {
    const out = sanitizeHTML(
      '<img src="https://tracker.example/p.gif"><img srcset="https://cdn.example/a.png 1x">' +
        '<div style="background:url(https://cdn.example/bg.png)">x</div>' +
        '<link rel="stylesheet" href="https://cdn.example/s.css"><iframe src="https://evil.example"></iframe>',
    );
    expect(out).not.toMatch(/https?:\/\//);
    expect(out).toContain('data-panel-blocked="remote"');
    expect(out).not.toMatch(/<iframe|<link/);
  });

  it('retire les adresses externes déguisées', () => {
    const backslashes = ['/\\evil.example/a', 'https:\\\\evil.example/a'];
    // Une tabulation est ignorée dans `src` ; dans `srcset`, elle sépare l'adresse de la taille.
    for (const src of [...backslashes, '/\t/evil.example/a']) {
      expect(sanitizeHTML(`<img src="${src}">`)).not.toMatch(/evil/);
    }
    for (const src of backslashes) {
      expect(sanitizeHTML(`<img srcset="${src} 1x, b.png 2x">`)).not.toMatch(/evil/);
    }
    const svg = '<svg><image href="https://evil.example/a"/></svg>';
    expect(sanitizeHTML(svg)).not.toMatch(/evil/);
    expect(sanitizeHTML('<img src="data:image/png;base64,AAAA">')).toContain('data:image/png');
  });

  it('retire les champs et ce qui recouvrirait l’application, garde le texte et la mise en forme', () => {
    const out = sanitizeHTML(
      '<div style="position:fixed;inset:0;z-index:9999;color:red">Reconnectez-vous' +
        '<input type="password"><textarea>x</textarea><button>Valider</button></div>' +
        '<p style="pos\\69tion:absolute;top:0;font-weight:bold">suite</p>',
    );
    expect(out).not.toMatch(/<input|<textarea|<button|position|z-index|inset|top:/);
    expect(out).toContain('Reconnectez-vous');
    expect(out).toContain('color: red');
    expect(out).toContain('font-weight: bold');
  });

  it('retire les identifiants et classes, qui prendraient les styles de l’application', () => {
    const out = sanitizeHTML('<div id="pop-up" class="panel-modal"><b class="x">Bonjour</b></div>');
    expect(out).toBe('<div><b>Bonjour</b></div>');
  });

  it('garde les liens, ouverts dans un nouvel onglet sans référent', () => {
    const out = sanitizeHTML('<a href="https://www.example.org/page">lien</a>');
    expect(out).toContain('href="https://www.example.org/page"');
    expect(out).toContain('target="_blank"');
    expect(out).toContain('rel="noopener noreferrer"');
  });
});
