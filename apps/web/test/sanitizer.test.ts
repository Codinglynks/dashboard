// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
// Filtre appliqué à tout le HTML des messages et du cahier de texte (EncodedHTMLDiv d'EDP → clearHTML).
import { sanitizeHTML } from '../src/vendor/edp/utils/html';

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

  it('garde les liens, ouverts dans un nouvel onglet sans référent', () => {
    const out = sanitizeHTML('<a href="https://www.example.org/page">lien</a>');
    expect(out).toContain('href="https://www.example.org/page"');
    expect(out).toContain('target="_blank"');
    expect(out).toContain('rel="noopener noreferrer"');
  });
});
