/**
 * Visite guidée : étapes, ancres sur les vrais éléments de l'interface et touches (logique pure, testée).
 * Les ancres sont des sélecteurs CSS essayés dans l'ordre ; si aucun ne donne un élément visible, la bulle est
 * centrée (cible absente : entrée masquée, bouton non rendu, journée sans devoir…).
 */

export type TourStepId = 'homeworks' | 'new-task' | 'linked-task' | 'agenda' | 'shortcuts';
export type TourPage = 'homeworks' | 'agenda';

export interface TourStepDef {
  id: TourStepId;
  /** Page à afficher avant de chercher l'ancre (`null` : la page courante convient). */
  page: TourPage | null;
  anchors: string[];
}

export const TOUR_STEPS: readonly TourStepDef[] = [
  {
    id: 'homeworks',
    page: null,
    // `#homeworks` seul désignerait aussi la page (ids en double) : on part de la barre de navigation.
    anchors: ['nav .header-button-list #homeworks a', '.header-menu #homeworks a'],
  },
  { id: 'new-task', page: 'homeworks', anchors: ['[data-tour="new-task"]'] },
  {
    id: 'linked-task',
    page: 'homeworks',
    anchors: ['.notebook-day.selected .task', '.notebook-day .task', '#notebook'],
  },
  {
    id: 'agenda',
    page: 'agenda',
    anchors: ['[data-tour="suggest-slots"]', '.timetable-layer-toggles', '#timetable-page'],
  },
  { id: 'shortcuts', page: null, anchors: [] },
];

/** Élément réellement affiché (un bouton rendu en double, dont une copie est masquée par le CSS, est écarté). */
export function isRendered(el: Element): boolean {
  return el.getClientRects().length > 0;
}

/** Premier élément visible trouvé par les sélecteurs, dans l'ordre ; `null` si aucun. */
export function findAnchor(
  selectors: readonly string[],
  root: ParentNode = document,
  visible: (el: Element) => boolean = isRendered,
): HTMLElement | null {
  for (const selector of selectors) {
    for (const el of root.querySelectorAll<HTMLElement>(selector)) {
      if (visible(el)) return el;
    }
  }
  return null;
}

/** Page (3e segment de `/app/:userId/<page>`) du chemin courant. */
export function currentPage(pathname: string): string {
  return pathname.split('/')[3] ?? '';
}

/** Page vers laquelle naviguer pour afficher l'étape, ou `null` si on y est déjà. */
export function pageToShow(step: TourStepDef, pathname: string): TourPage | null {
  return step.page && currentPage(pathname) !== step.page ? step.page : null;
}

export type TourKeyAction = 'next' | 'prev' | 'quit' | null;

export interface TourKeyEvent {
  key: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  /** Saisie en cours (champ de texte, liste, zone éditable) : les flèches lui appartiennent. */
  typing: boolean;
}

/** Échap quitte ; ← et → changent de bulle, sauf pendant une saisie ou avec un modificateur (raccourcis d'EDP). */
export function tourKeyAction(e: TourKeyEvent): TourKeyAction {
  if (e.key === 'Escape') return 'quit';
  if (e.typing || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return null;
  if (e.key === 'ArrowRight') return 'next';
  if (e.key === 'ArrowLeft') return 'prev';
  return null;
}
