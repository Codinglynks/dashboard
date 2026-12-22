/**
 * Complète le filtre HTML d'EDP (vendor/edp/utils/html.js) pour les messages et le cahier de textes. EDP et
 * Panel partagent la même instance de DOMPurify : ces crochets s'appliquent à tous ses appels.
 *
 * - un message ne peut pas recouvrir l'application ni demander une saisie (fausse page de connexion) ;
 * - ses `id` et `class` sont retirés : ils lui donneraient les styles de l'application (fenêtre plein écran…) ;
 * - les adresses externes déguisées (`/\\exemple.com`) sont réécrites pour que le filtre d'EDP les retire.
 */
import DOMPurify from 'dompurify';

/** Champs et boutons : un message n'a rien à faire saisir. Leur texte est conservé. */
const FORM_TAGS = ['input', 'button', 'select', 'option', 'textarea'];

/** Propriétés qui sortent un élément de sa place dans le message. */
const OVERLAY_PROPERTIES = [
  'position',
  'z-index',
  'inset',
  'top',
  'right',
  'bottom',
  'left',
  'transform',
  'translate',
  'scale',
];

const URL_ATTRIBUTES = ['src', 'background', 'poster', 'data', 'xlink:href'];

/** Adresse absolue lue comme le navigateur, qui accepte `\\`, les tabulations ou `https:exemple`. */
function resolve(value: string): URL | null {
  try {
    return new URL(value, window.location.href);
  } catch {
    return null;
  }
}

function isExternal(value: string | null): boolean {
  const url = value ? resolve(value) : null;
  if (!url) return false;
  return /^https?:$/.test(url.protocol) && url.origin !== window.location.origin;
}

function normalizeUrl(value: string): string {
  return isExternal(value) ? (resolve(value)?.href ?? value) : value;
}

function normalizeSrcset(value: string): string {
  return value
    .split(',')
    .map((part) => {
      const [url = '', ...size] = part.trim().split(/\s+/);
      return [normalizeUrl(url), ...size].join(' ');
    })
    .join(', ');
}

DOMPurify.addHook('uponSanitizeElement', (_node, data) => {
  if (FORM_TAGS.includes(data.tagName)) data.allowedTags[data.tagName] = false;
});

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  node.removeAttribute('id');
  node.removeAttribute('class');
  for (const name of URL_ATTRIBUTES) {
    const value = node.getAttribute(name);
    if (value) node.setAttribute(name, normalizeUrl(value));
  }
  // `href` d'une image SVG : chargé tout seul, contrairement à celui d'un lien.
  if (node.nodeName.toLowerCase() !== 'a' && isExternal(node.getAttribute('href'))) {
    node.removeAttribute('href');
  }
  const srcset = node.getAttribute('srcset');
  if (srcset) node.setAttribute('srcset', normalizeSrcset(srcset));

  // Lu par le navigateur, donc sans échappements CSS (`u\\72l(` redevient `url(`).
  const { style } = node as HTMLElement;
  if (!style || !node.hasAttribute('style')) return;
  for (const name of OVERLAY_PROPERTIES) style.removeProperty(name);
  for (const name of Array.from(style)) {
    if (/url\(|image-set\(/i.test(style.getPropertyValue(name))) style.removeProperty(name);
  }
});
