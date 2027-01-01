import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { removeBetween } from '@panel/shared';
import { describe, expect, it } from 'vitest';

/**
 * Aucune requête ne doit partir vers un autre domaine que le nôtre : pas d'URL absolue externe dans
 * apps/web/src (ni dans index.html), hors liens <a> de crédit explicitement listés ci-dessous.
 * Les commentaires sont ignorés (ils ne déclenchent aucune requête).
 */
const ROOT = join(__dirname, '..');
const SRC = join(ROOT, 'src');

/** Espaces de noms XML/SVG : identifiants, jamais téléchargés. */
const NAMESPACES = [/^http:\/\/www\.w3\.org\//];

/** Liens de crédit (balise <a>, ouverts seulement au clic). */
const CREDIT_LINKS = new Set(['https://github.com/Magic-Fish-Labs/Ecole-Directe-Plus']);

/** Test de connectivité (src/panel/offline/status.ts) : réponse vide, sans cookie ni référent, pour ne pas confondre panne du serveur et absence d'Internet. */
const CONNECTIVITY_CHECK = new Set(['https://connectivitycheck.gstatic.com/generate_204']);

/** Connexion Google par FedCM (src/panel/auth/googleFedcm.ts) : appel du navigateur, au clic sur le bouton. */
const FEDCM_CONFIG = new Set(['https://accounts.google.com/gsi/fedcm/config/active.json']);

/** IA sans clé (src/panel/ai/keyless.ts) : seulement si l'utilisateur l'a activée, sans cookie ni référent. */
const KEYLESS_AI = new Set(['https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions']);

/** Turnstile (src/panel/auth/turnstile.ts) : pages de connexion seulement, et lien vers son avenant de confidentialité. */
const TURNSTILE = new Set([
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit',
  'https://www.cloudflare.com/turnstile-privacy-policy/',
]);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.(tsx?|jsx?|css|html|json)$/.test(name) && !name.endsWith('.md') ? [path] : [];
  });
}

/** Retire les commentaires /* … *\/ et // … (sans toucher aux « // » des URL dans les chaînes). */
function stripComments(code: string): string {
  const text = code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:"'`\\])\/\/[^\n]*/g, '$1');
  return removeBetween(text, '<!--', '-->');
}

function externalUrls(path: string): string[] {
  const code = stripComments(readFileSync(path, 'utf8'));
  const urls = code.match(/(?:https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}[^\s"'`)<>]*/gi) ?? [];
  return urls
    .filter((u) => /^(https?:)?\/\//i.test(u))
    .filter((u) => !NAMESPACES.some((re) => re.test(u)))
    .filter((u) => !CREDIT_LINKS.has(u.replace(/[.,;]+$/, '')))
    .filter((u) => !CONNECTIVITY_CHECK.has(u.replace(/[.,;]+$/, '')))
    .filter((u) => !FEDCM_CONFIG.has(u.replace(/[.,;]+$/, '')))
    .filter((u) => !KEYLESS_AI.has(u.replace(/[.,;]+$/, '')))
    .filter((u) => !TURNSTILE.has(u));
}

describe('aucun domaine externe dans le frontend', () => {
  it('apps/web/src et index.html ne référencent aucune URL absolue externe', () => {
    const offenders: string[] = [];
    for (const path of [...files(SRC), join(ROOT, 'index.html')]) {
      for (const url of externalUrls(path)) offenders.push(`${relative(ROOT, path)} : ${url}`);
    }
    expect(offenders).toEqual([]);
  });

  it('les liens de crédit autorisés sont bien des liens <a>', () => {
    const account = readFileSync(join(SRC, 'panel/pages/AccountPage.tsx'), 'utf8');
    for (const link of CREDIT_LINKS) {
      expect(account).toContain(link);
      expect(account).toMatch(
        /<a href=\{EDP_REPOSITORY\} target="_blank" rel="noopener noreferrer">/,
      );
    }
  });

  it('la CSP autorise l’IA sans clé, et rien d’autre chez OVHcloud', () => {
    const headers = readFileSync(join(ROOT, 'public/_headers'), 'utf8');
    const hosts = [...KEYLESS_AI].map((url) => new URL(url).origin);
    expect(headers.match(/https:\/\/[^\s;]*ovh[^\s;]*/g)).toEqual(hosts);
  });

  it('la CSP n’autorise un script externe que pour Turnstile', () => {
    const headers = readFileSync(join(ROOT, 'public/_headers'), 'utf8');
    expect(headers).toContain("script-src 'self' https://challenges.cloudflare.com;");
    expect(headers).toContain('frame-src https://challenges.cloudflare.com;');
  });

  it('le test détecte bien une URL externe', () => {
    expect(
      stripComments('const a = "https://cdn.example.com/x.js"; // https://ignored.example').match(
        /https?:\/\/[^\s"]+/g,
      ),
    ).toEqual(['https://cdn.example.com/x.js']);
  });
});
