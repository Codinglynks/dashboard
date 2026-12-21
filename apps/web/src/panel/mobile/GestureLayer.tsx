/**
 * Gestes tactiles, branchés une seule fois sur le document (aucune modification de vendor/edp) :
 *  - tirer pour rafraîchir (page qui déclare `useRefreshHandler`), indicateur au style EDP ;
 *  - glisser une carte (devoir ou tâche) vers la droite pour la marquer faite, avec « Annuler » ; désactivable
 *    dans les Paramètres (`touchGestures`) ; la case à cocher fait la même chose ;
 *  - glisser une bottom sheet vers le bas pour la fermer (la croix fait la même chose).
 * Les règles (seuils, axe, vitesse) sont dans gestures.ts ; ici, uniquement le DOM.
 * Conflit avec le défilement : l'axe se verrouille après 10 px, le vertical l'emporte (gestures.ts) ; un geste ne
 * commence que si rien ne peut défiler plus haut ; `preventDefault` n'est appelé qu'une fois le geste engagé.
 * Un second doigt ou `touchcancel` annule sans rien valider.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useEdp } from '../../edp/EdpProvider';
import { LoadingAnimation } from '../../edp/components';
import { useCreateNotification } from '../../vendor/edp/components/generic/PopUps/Notification';
import { useRefreshAction } from './refresh';
import {
  DragTracker,
  PULL_THRESHOLD,
  atTop,
  pullDistance,
  pullPhase,
  pullProgress,
  sheetCommits,
  swipeCommits,
  swipeOffset,
  swipeThreshold,
} from './gestures';
import type { PullPhase } from './gestures';

const CARD = '.upcoming-assignments, .detailed-task, .task';
const FIELD = 'input, textarea, select, [contenteditable="true"]';
const isMobileLayout = () => window.matchMedia('(max-width: 767.98px)').matches;

type AddNotification = (
  content: React.ReactNode,
  options: { customClass?: string; timer?: number | 'infinite' },
) => void;

/** Cases à cocher d'une carte non terminée, ou `null` si la carte n'est pas « cochable » ou déjà faite. */
function doneCheckbox(card: Element): HTMLInputElement | null {
  const input = card.querySelector<HTMLInputElement>('label.check-box input[type="checkbox"]');
  return input && !input.checked && !input.disabled ? input : null;
}

/** `scrollTop` de tous les conteneurs défilants entre l'élément touché et `root` (inclus). */
function scrollTopsAbove(el: Element, root: Element): number[] {
  const tops: number[] = [];
  for (let n: Element | null = el; n; n = n.parentElement) {
    if (n.scrollHeight > n.clientHeight + 1) tops.push(n.scrollTop);
    if (n === root) break;
  }
  return tops;
}

export function GestureLayer() {
  const edp = useEdp();
  const settings = edp.useUserSettings();
  const swipeEnabled = settings.get('touchGestures') !== false;
  const refresh = useRefreshAction();
  const addNotification = (useCreateNotification as () => AddNotification | undefined)();

  // Valeurs courantes lues par les écouteurs (installés une seule fois).
  const live = useRef({ swipeEnabled, refresh, addNotification });
  live.current = { swipeEnabled, refresh, addNotification };

  // `touch-action: pan-y` sur les cartes seulement quand le glisser est actif (sinon le carrousel garde son geste).
  useEffect(() => {
    document.documentElement.classList.toggle('gestures-swipe', swipeEnabled);
    return () => document.documentElement.classList.remove('gestures-swipe');
  }, [swipeEnabled]);

  const [ptr, setPtr] = useState<{ distance: number; phase: PullPhase | 'refreshing' }>({
    distance: 0,
    phase: 'idle',
  });

  useEffect(() => {
    if (!window.matchMedia('(pointer: coarse)').matches) return;
    const tracker = new DragTracker();
    type Mode = 'swipe' | 'ptr' | 'sheet';
    let candidates: Mode[] = [];
    let mode: Mode | null = null;
    let card: HTMLElement | null = null;
    let input: HTMLInputElement | null = null;
    let sheet: HTMLElement | null = null;
    let main: HTMLElement | null = null;
    let width = 0;
    let sheetAtTop = false;
    let refreshing = false;

    const reset = () => {
      if (card) {
        card.classList.remove('swiping', 'swipe-armed');
        card.style.removeProperty('--swipe-x');
      }
      if (sheet) sheet.classList.remove('dragging');
      tracker.cancel();
      candidates = [];
      mode = null;
      card = input = sheet = null;
      if (!refreshing) setPtr({ distance: 0, phase: 'idle' });
    };

    const onStart = (e: TouchEvent) => {
      reset();
      if (e.touches.length !== 1) return;
      const target = e.target;
      if (!(target instanceof Element) || target.closest(FIELD)) return;
      const t = e.touches[0]!;
      const sheetEl = target.closest<HTMLElement>('#pop-up-background');
      if (sheetEl) {
        // Fenêtre sans croix (`PanelModal` non fermable) : elle ne se ferme pas en glissant.
        if (!isMobileLayout() || !sheetEl.querySelector('.default-closing-cross')) return;
        sheet = sheetEl;
        // Un bloc défilant dans la feuille (liste, champ) garde son défilement tant qu'il n'est pas en haut.
        sheetAtTop = atTop(scrollTopsAbove(target, sheetEl));
        candidates = ['sheet'];
      } else {
        main = document.querySelector<HTMLElement>('main.content');
        if (!main || !main.contains(target) || document.querySelector('#pop-up, #bottom-sheet'))
          return;
        const c = target.closest<HTMLElement>(CARD);
        if (c && live.current.swipeEnabled && doneCheckbox(c)) {
          card = c;
          input = doneCheckbox(c);
          width = c.getBoundingClientRect().width;
          candidates.push('swipe');
        }
        if (live.current.refresh && !refreshing && atTop(scrollTopsAbove(target, main))) {
          candidates.push('ptr');
        }
      }
      if (candidates.length) tracker.start(t.clientX, t.clientY, e.timeStamp);
    };

    const onMove = (e: TouchEvent) => {
      if (!tracker.tracking) return;
      if (e.touches.length !== 1) return reset();
      const t = e.touches[0]!;
      const s = tracker.move(t.clientX, t.clientY, e.timeStamp);
      if (!s || s.axis === null) return;
      if (mode === null) {
        // Axe verrouillé : un seul geste peut s'engager, sinon c'est le défilement natif.
        if (s.axis === 'x' && s.dx > 0 && candidates.includes('swipe')) mode = 'swipe';
        else if (s.axis === 'y' && s.dy > 0 && candidates.includes('sheet') && sheetAtTop)
          mode = 'sheet';
        else if (s.axis === 'y' && s.dy > 0 && candidates.includes('ptr')) mode = 'ptr';
        else return reset();
        if (mode === 'swipe') card!.classList.add('swiping');
        if (mode === 'sheet') sheet!.classList.add('dragging');
      }
      if (e.cancelable) e.preventDefault();
      if (mode === 'swipe') {
        card!.style.setProperty('--swipe-x', `${swipeOffset(s.dx, width)}px`);
        const armed = s.dx >= swipeThreshold(width);
        if (armed !== card!.classList.contains('swipe-armed')) {
          card!.classList.toggle('swipe-armed', armed);
          if (armed) navigator.vibrate?.(8);
        }
      } else if (mode === 'sheet') {
        sheet!.style.setProperty('--sheet-drag', `${Math.max(0, s.dy)}px`);
      } else if (mode === 'ptr') {
        const distance = pullDistance(s.dy);
        setPtr({ distance, phase: pullPhase(distance) });
      }
    };

    const onEnd = () => {
      if (!tracker.tracking) return;
      const s = tracker.end();
      const m = mode;
      if (!s || !m) return reset();
      if (m === 'swipe' && card && input) {
        const commit = swipeCommits(s.dx, width, s.vx);
        const target = card;
        const box = input;
        const label = target.textContent?.trim().slice(0, 60) ?? '';
        reset();
        // Le geste a eu lieu : le clic qui suit le relâchement ne doit pas ouvrir la carte.
        const stop = (ev: Event) => ev.stopPropagation();
        window.addEventListener('click', stop, { capture: true, once: true });
        setTimeout(() => window.removeEventListener('click', stop, true), 400);
        if (commit) markDone(box, label);
      } else if (m === 'sheet' && sheet) {
        const el = sheet;
        if (sheetCommits(s.dy, s.vy)) {
          // L'animation de fermeture démarre au point où le doigt a lâché (--sheet-drag, floating.css).
          el.querySelector<HTMLElement>('.default-closing-cross')?.click();
          tracker.cancel();
          candidates = [];
          mode = null;
        } else {
          reset();
        }
      } else if (m === 'ptr') {
        const armed = pullDistance(s.dy) >= PULL_THRESHOLD * 0.85;
        const action = live.current.refresh;
        if (armed && action && !refreshing) {
          refreshing = true;
          tracker.cancel();
          setPtr({ distance: PULL_THRESHOLD * 0.7, phase: 'refreshing' });
          Promise.resolve()
            .then(() => action())
            .catch(() => live.current.addNotification?.('Actualisation impossible.', {}))
            .finally(() => {
              refreshing = false;
              setPtr({ distance: 0, phase: 'idle' });
            });
        }
        mode = null;
        candidates = [];
        if (!refreshing) setPtr({ distance: 0, phase: 'idle' });
      }
    };

    function markDone(box: HTMLInputElement, label: string) {
      box.click();
      live.current.addNotification?.(
        <span className="panel-undo-toast">
          Marqué comme fait
          <button
            type="button"
            className="panel-undo-button"
            onClick={() => {
              const current = box.isConnected ? box : findDoneCard(label);
              if (current?.checked) current.click();
            }}
          >
            Annuler
          </button>
        </span>,
        { timer: 6000 },
      );
    }

    /** Retrouve la carte si React a recréé le nœud pendant la mise à jour. */
    function findDoneCard(label: string): HTMLInputElement | null {
      for (const c of document.querySelectorAll(CARD)) {
        const i = c.querySelector<HTMLInputElement>('label.check-box input[type="checkbox"]');
        if (i?.checked && (c.textContent ?? '').trim().startsWith(label.slice(0, 20))) return i;
      }
      return null;
    }

    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchmove', onMove, { passive: false });
    document.addEventListener('touchend', onEnd, { passive: true });
    document.addEventListener('touchcancel', reset, { passive: true });
    return () => {
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchmove', onMove);
      document.removeEventListener('touchend', onEnd);
      document.removeEventListener('touchcancel', reset);
      reset();
    };
  }, []);

  if (ptr.phase === 'idle') return null;
  const progress = ptr.phase === 'refreshing' ? 1 : pullProgress(ptr.distance);
  return createPortal(
    <div
      className={`panel-ptr ${ptr.phase}`}
      style={{ ['--ptr-y' as string]: `${ptr.distance}px` }}
      role="status"
      aria-label={ptr.phase === 'refreshing' ? 'Actualisation…' : 'Tirer pour actualiser'}
    >
      {ptr.phase === 'refreshing' ? (
        <LoadingAnimation />
      ) : (
        <svg viewBox="0 0 36 36" aria-hidden="true">
          <circle cx="18" cy="18" r="14" className="ptr-track" />
          <circle
            cx="18"
            cy="18"
            r="14"
            className="ptr-arc"
            strokeDasharray={`${progress * 88} 88`}
          />
        </svg>
      )}
    </div>,
    document.body,
  );
}
