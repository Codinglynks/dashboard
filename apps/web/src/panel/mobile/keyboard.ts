/**
 * Clavier virtuel : hauteur masquée par le clavier, d'après la VisualViewport API.
 *
 * Sur iOS Safari (et Chrome Android par défaut), le clavier recouvre la page sans redimensionner le viewport de
 * mise en page : `position: fixed; bottom: 0` reste sous le clavier. `visualViewport.height` diminue en revanche.
 * Le décalage est publié dans `--kb-inset` (px) sur <html> ; mobile.css s'en sert pour relever les bottom sheets.
 */
import { useEffect } from 'react';

export interface ViewportLike {
  height: number;
  offsetTop: number;
}

/** Hauteur recouverte par le clavier (px, ≥ 0). Sous 1px : arrondis de la barre d'adresse, pas un clavier. */
export function keyboardInset(layoutHeight: number, vv: ViewportLike): number {
  const covered = layoutHeight - vv.height - vv.offsetTop;
  return covered > 1 ? Math.round(covered) : 0;
}

const isField = (el: Element | null): el is HTMLElement =>
  el instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);

/** Publie `--kb-inset` et garde le champ actif visible quand le clavier s'ouvre (tactile seulement). */
export function useKeyboardInset(): void {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv || !window.matchMedia?.('(pointer: coarse)').matches) return;
    const root = document.documentElement;
    let previous = 0;
    const update = () => {
      const inset = keyboardInset(window.innerHeight, vv);
      root.style.setProperty('--kb-inset', `${inset}px`);
      if (inset > 0 && previous === 0 && isField(document.activeElement)) {
        // Après le relèvement de la feuille : le champ ne reste pas sous le clavier.
        requestAnimationFrame(() =>
          (document.activeElement as HTMLElement | null)?.scrollIntoView({
            block: 'center',
            behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
              ? 'auto'
              : 'smooth',
          }),
        );
      }
      previous = inset;
    };
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    update();
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
      root.style.removeProperty('--kb-inset');
    };
  }, []);
}
