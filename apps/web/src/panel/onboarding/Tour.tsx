/**
 * Visite guidée : 5 bulles non modales posées sur les vrais éléments de l'interface (Cahier de texte, « Nouvelle
 * tâche », tâche liée à un devoir, Agenda, raccourcis clavier). Lancée par l'assistant (étape « Visite guidée ») ou
 * seule depuis les Paramètres ; elle se quitte à tout moment (Échap, « Quitter »).
 *
 * Accessibilité : la bulle est un `role="dialog"` non modal qui reçoit le focus à chaque bulle, une région
 * `aria-live` annonce « Bulle n sur m », Échap quitte, ← et → changent de bulle, tout se fait au clavier.
 * Les raccourcis Ctrl + Alt + … d'EDP sont désactivés pendant la visite (`body[data-panel-tour]`).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { autoUpdate, flip, offset, shift, useFloating } from '@floating-ui/react';
import { Button, KeyboardKey } from '../../edp/components';
import { useEdp } from '../../edp/EdpProvider';
import { useIntegrations } from '../AppShell';
import { TourContext } from './TourContext';
import type { TourControl } from './TourContext';
import { TOUR_STEPS, findAnchor, pageToShow, tourKeyAction } from './tour-steps';
import type { TourStepDef, TourStepId } from './tour-steps';
import './tour.css';

type OnEnd = (completed: boolean) => void;

interface Run {
  onEnd?: OnEnd;
  /** Chemin à retrouver à la fin (la visite change de page). */
  origin: string;
  opener: HTMLElement | null;
}

export function TourProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const locationRef = useRef(location);
  locationRef.current = location;
  const [run, setRun] = useState<Run | null>(null);

  const start = useCallback<NonNullable<TourControl['start']>>((onEnd) => {
    const l = locationRef.current;
    setRun({
      onEnd,
      origin: `${l.pathname}${l.search}${l.hash}`,
      opener: document.activeElement instanceof HTMLElement ? document.activeElement : null,
    });
  }, []);

  const end = useCallback(
    (completed: boolean) => {
      if (!run) return;
      setRun(null);
      navigate(run.origin, { replace: true });
      run.opener?.focus?.();
      run.onEnd?.(completed);
    },
    [run, navigate],
  );

  const value = useMemo<TourControl>(() => ({ active: run !== null, start }), [run, start]);

  return (
    <TourContext.Provider value={value}>
      {children}
      {run && <TourOverlay onEnd={end} />}
    </TourContext.Provider>
  );
}

/* --------------------------------- Contenu --------------------------------- */

const SHORTCUTS: { keys: ReactNode; label: string }[] = [
  {
    keys: <KeyboardKey keyName="t">T</KeyboardKey>,
    label: 'alterner thème clair et sombre',
  },
  {
    keys: <KeyboardKey keyName="d">D</KeyboardKey>,
    label: 'changer le mode d’affichage',
  },
  {
    keys: (
      <>
        <KeyboardKey keyName="ArrowLeft">←</KeyboardKey> /{' '}
        <KeyboardKey keyName="ArrowRight">→</KeyboardKey>
      </>
    ),
    label: 'page précédente ou suivante',
  },
  {
    keys: <KeyboardKey keyName="1">1 à 7</KeyboardKey>,
    label: 'accueil, notes, cahier de texte, agenda, messagerie, paramètres, compte',
  },
  {
    keys: <KeyboardKey keyName="f">F</KeyboardKey>,
    label: 'plein écran',
  },
];

function stepContent(
  id: TourStepId,
  env: { canPlan: boolean; hasTarget: boolean },
): { title: string; body: ReactNode } {
  switch (id) {
    case 'homeworks':
      return {
        title: 'Le Cahier de texte',
        body: 'Vos devoirs École Directe et vos propres tâches sont réunis ici, jour par jour.',
      };
    case 'new-task':
      return {
        title: 'Nouvelle tâche',
        body: 'Ce bouton crée une tâche : titre, échéance, priorité, durée estimée. Elle apparaît dans le Cahier comme un devoir.',
      };
    case 'linked-task':
      return {
        title: 'Une tâche liée à un devoir',
        body: env.hasTarget
          ? 'Ouvrez un devoir : « Réviser » (ou « Tâche liée ») crée une tâche rattachée à ce devoir. Elle s’affiche juste après lui.'
          : 'Dès qu’un devoir est affiché, « Réviser » (ou « Tâche liée ») crée une tâche rattachée à ce devoir. Elle s’affiche juste après lui.',
      };
    case 'agenda':
      return {
        title: 'Planifier dans l’Agenda',
        body: env.canPlan
          ? '« Proposer des créneaux » repère vos créneaux libres et y place vos tâches dans Google Agenda.'
          : '« Proposer des créneaux » place vos tâches dans vos créneaux libres. Connectez d’abord Google Agenda dans les Paramètres.',
      };
    case 'shortcuts':
      return {
        title: 'Raccourcis clavier',
        body: (
          <>
            <p>
              Avec <KeyboardKey keyName="Control">Ctrl</KeyboardKey>{' '}
              <KeyboardKey keyName="Alt">Alt</KeyboardKey> :
            </p>
            <ul className="panel-tour-shortcuts">
              {SHORTCUTS.map((s) => (
                <li key={s.label}>
                  <span className="panel-tour-keys">{s.keys}</span> {s.label}
                </li>
              ))}
            </ul>
          </>
        ),
      };
  }
}

/* --------------------------------- Surcouche --------------------------------- */

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName.toUpperCase())
  );
}

/**
 * Rectangle de la cible, relu à chaque image tant qu'elle existe : la mise en page peut bouger sans que la cible
 * change de taille (page qui finit de se charger, défilement d'un conteneur interne, transitions d'EDP).
 */
function useRect(el: HTMLElement | null): DOMRect | null {
  const [rect, setRect] = useState<DOMRect | null>(null);
  useEffect(() => {
    if (!el) {
      setRect(null);
      return;
    }
    let frame = 0;
    const tick = () => {
      const next = el.getBoundingClientRect();
      setRect((old) =>
        old &&
        old.x === next.x &&
        old.y === next.y &&
        old.width === next.width &&
        old.height === next.height
          ? old
          : next,
      );
      frame = window.requestAnimationFrame(tick);
    };
    tick();
    return () => window.cancelAnimationFrame(frame);
  }, [el]);
  return rect;
}

function TourOverlay({ onEnd }: { onEnd: OnEnd }) {
  const edp = useEdp();
  const { google } = useIntegrations();
  const navigate = useNavigate();
  const location = useLocation();
  const pathRef = useRef(location.pathname);
  pathRef.current = location.pathname;
  const [index, setIndex] = useState(0);
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const [settled, setSettled] = useState(false);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const step: TourStepDef = TOUR_STEPS[index] ?? TOUR_STEPS[0]!;
  const last = index === TOUR_STEPS.length - 1;
  const canPlan = Boolean(google?.enabled && google.features.calendar && !google.needsReauth);

  // Les raccourcis d'EDP sont coupés pendant la visite.
  useEffect(() => {
    document.body.dataset.panelTour = '1';
    return () => {
      delete document.body.dataset.panelTour;
    };
  }, []);

  // Page de l'étape, puis recherche de l'ancre (la page peut mettre un moment à s'afficher).
  useEffect(() => {
    setTarget(null);
    setSettled(false);
    const page = pageToShow(step, pathRef.current);
    if (page) navigate(`/app/${edp.activeAccount}/${page}`, { replace: true });
    if (step.anchors.length === 0) {
      setSettled(true);
      return;
    }
    let tries = 0;
    const look = () => {
      const el = findAnchor(step.anchors);
      tries += 1;
      if (el || tries >= 20) {
        window.clearInterval(timer);
        if (el) el.scrollIntoView({ block: 'center', inline: 'nearest' });
        setTarget(el);
        setSettled(true);
      }
    };
    const timer = window.setInterval(look, 100);
    return () => window.clearInterval(timer);
  }, [index, step, navigate, edp.activeAccount]);

  // Le focus va sur la bulle à chaque bulle.
  useEffect(() => {
    if (settled) bubbleRef.current?.focus();
  }, [settled, index]);

  const next = useCallback(() => {
    if (last) onEnd(true);
    else setIndex((i) => i + 1);
  }, [last, onEnd]);
  const prev = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const action = tourKeyAction({
        key: event.key,
        ctrlKey: event.ctrlKey,
        altKey: event.altKey,
        metaKey: event.metaKey,
        shiftKey: event.shiftKey,
        typing: isTyping(event.target),
      });
      if (!action) return;
      event.preventDefault();
      if (action === 'quit') onEnd(false);
      else if (action === 'next') next();
      else prev();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [next, prev, onEnd]);

  const { refs, floatingStyles } = useFloating({
    placement: 'bottom',
    middleware: [offset(14), flip({ padding: 8 }), shift({ padding: 8 })],
    whileElementsMounted: (reference, floating, update) =>
      autoUpdate(reference, floating, update, { animationFrame: true }),
  });
  useEffect(() => {
    refs.setReference(target);
  }, [refs, target]);

  const rect = useRect(target);
  const { title, body } = stepContent(step.id, { canPlan, hasTarget: target !== null });
  const centered = settled && !target;
  const titleId = 'panel-tour-title';
  const bodyId = 'panel-tour-body';

  return createPortal(
    <>
      {rect ? (
        <div
          className="panel-tour-spotlight"
          style={{
            top: rect.top - 6,
            left: rect.left - 6,
            width: rect.width + 12,
            height: rect.height + 12,
          }}
          aria-hidden="true"
        />
      ) : (
        <div className="panel-tour-dim" aria-hidden="true" />
      )}
      {settled && (
        <div
          ref={(node) => {
            bubbleRef.current = node;
            refs.setFloating(node);
          }}
          className={`panel-tour-bubble${centered ? ' centered' : ''}`}
          style={centered ? undefined : floatingStyles}
          role="dialog"
          aria-modal="false"
          aria-labelledby={titleId}
          aria-describedby={bodyId}
          tabIndex={-1}
        >
          <p className="panel-visually-hidden" role="status" aria-live="polite">
            {`Bulle ${index + 1} sur ${TOUR_STEPS.length} : ${title}`}
          </p>
          <h2 id={titleId}>{title}</h2>
          <div id={bodyId} className="panel-tour-body">
            {typeof body === 'string' ? <p>{body}</p> : body}
          </div>
          <div className="panel-tour-footer">
            <span className="panel-tour-count" aria-hidden="true">
              {index + 1} / {TOUR_STEPS.length}
            </span>
            <div className="panel-tour-buttons">
              <button type="button" className="panel-onboarding-link" onClick={() => onEnd(false)}>
                Quitter
              </button>
              <Button disabled={index === 0} onClick={prev}>
                Précédent
              </Button>
              <Button className="panel-tour-next" onClick={next}>
                {last ? 'Terminer' : 'Suivant'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>,
    document.body,
  );
}
