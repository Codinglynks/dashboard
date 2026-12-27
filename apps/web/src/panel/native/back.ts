/**
 * Bouton retour d'Android : ferme d'abord ce qui est ouvert par-dessus la page, puis revient en arrière, puis
 * quitte. Les composants d'EDP se ferment par leur propre croix ou leur propre bouton, avec leur animation.
 */

const OPEN_LAYERS = '#pop-up:not(.closing), #bottom-sheet:not(.closing)';
const CLOSING_LAYERS = '#pop-up.closing, #bottom-sheet.closing';

const escape = (target: EventTarget) =>
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
  );

/** Ferme l'élément le plus haut ; faux si rien n'est ouvert. */
export function closeTopLayer(doc: Document = document): boolean {
  if (doc.fullscreenElement) {
    void doc.exitFullscreen();
    return true;
  }
  // Mini-tour : affiché au-dessus de tout, il se quitte par Échap.
  const tour = doc.querySelector('.panel-tour-bubble');
  if (tour) {
    escape(tour);
    return true;
  }
  const menu = doc.querySelector<HTMLElement>(
    '.drop-down-menu.focus .selected, #account-selector[data-state="open"] #active-account',
  );
  if (menu) {
    menu.click();
    return true;
  }
  const layer = [...doc.querySelectorAll<HTMLElement>(OPEN_LAYERS)].at(-1);
  // Fermeture déjà en cours : un second appui rapide ne doit pas quitter la page.
  if (!layer) return doc.querySelector(CLOSING_LAYERS) !== null;
  const cross = layer.querySelector<HTMLElement>('.default-closing-cross, #close-button');
  // Sans croix : Échap, que PanelModal arrête si la fenêtre ne doit être fermée que par un de ses boutons.
  if (cross) cross.click();
  else escape(layer);
  return true;
}

export interface BackContext {
  closeLayer: () => boolean;
  canGoBack: boolean;
  /** Position dans l'historique de react-router (`history.state.idx`) : 0 sur la première page de l'application. */
  index: number;
  goBack: () => void;
  exit: () => void;
}

export function handleBack({ closeLayer, canGoBack, index, goBack, exit }: BackContext): void {
  if (closeLayer()) return;
  if (canGoBack && index > 0) goBack();
  else exit();
}

export function historyIndex(state: unknown): number {
  const idx = (state as { idx?: unknown } | null)?.idx;
  return typeof idx === 'number' ? idx : 0;
}
