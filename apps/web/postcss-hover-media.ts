/**
 * Plugin PostCSS : enveloppe toute règle dont un sélecteur contient `:hover` dans `@media (hover: hover)`.
 *
 * Pourquoi : sur écran tactile, `:hover` reste « collé » après un toucher. Le CSS d'Ecole Directe Plus
 * (src/vendor/edp, ~150 règles) n'est pas écrit pour cela et ne doit pas être modifié ; la transformation se fait
 * donc au build, sans toucher aux sources. Sur desktop (`hover: hover`), le rendu est identique : même règle, même
 * position dans la feuille, même spécificité.
 *
 * Seuls les sélecteurs contenant `:hover` sont déplacés (`a:hover, a:focus-visible` garde `:focus-visible`).
 * Limite : un sélecteur qui mélange `:hover` et `:focus-visible` dans un `:is()` n'agit plus au focus clavier sur
 * un appareil sans survol (cas marginal).
 */
import type { AtRule, Plugin, Rule } from 'postcss';

const QUERY = '(hover: hover)';

function skip(rule: Rule): boolean {
  type Node = { type: string; parent?: Node };
  for (let node: Node | undefined = rule.parent as Node | undefined; node; node = node.parent) {
    if (node.type !== 'atrule') continue;
    const at = node as unknown as AtRule;
    if (/keyframes$/i.test(at.name)) return true;
    if (at.name === 'media' && at.params.replace(/\s+/g, ' ') === QUERY) return true;
  }
  return false;
}

export function splitHoverSelectors(selectors: string[]): { hover: string[]; other: string[] } {
  const hover: string[] = [];
  const other: string[] = [];
  for (const s of selectors) (s.includes(':hover') ? hover : other).push(s);
  return { hover, other };
}

export default function hoverMedia(): Plugin {
  return {
    postcssPlugin: 'panel-hover-media',
    Rule(rule, { AtRule }) {
      if (skip(rule)) return;
      const { hover, other } = splitHoverSelectors(rule.selectors);
      if (hover.length === 0) return;
      const media = new AtRule({ name: 'media', params: QUERY });
      const clone = rule.clone({ selectors: hover });
      media.append(clone);
      if (other.length > 0) {
        rule.selectors = other;
        rule.after(media);
      } else {
        rule.replaceWith(media);
      }
    },
  };
}
hoverMedia.postcss = true;
