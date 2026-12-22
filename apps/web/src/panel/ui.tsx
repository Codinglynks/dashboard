/**
 * Briques communes des pages du panel, dans le style d'EDP : chargement, état vide, erreur, et hook de
 * chargement de données. Les fenêtres elles-mêmes sont les composants Window d'EDP.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { ApiError, errorMessage } from '../api';
import {
  Button,
  EmptyStateIllustration,
  LoadingAnimation,
  PopUp,
  WindowContent,
} from '../edp/components';

export interface Loaded<T> {
  data: T | undefined;
  error: unknown;
  loading: boolean;
  reload: () => Promise<void>;
  setData: (update: T | ((old: T | undefined) => T)) => void;
}

/** Charge des données au montage (et quand `deps` change), avec rechargement manuel. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[] = []): Loaded<T> {
  const [data, setDataState] = useState<T | undefined>(undefined);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const loadRef = useRef(load);
  loadRef.current = load;
  const generation = useRef(0);

  const reload = useCallback(async () => {
    const current = ++generation.current;
    setLoading(true);
    try {
      const result = await loadRef.current();
      if (current === generation.current) {
        setDataState(result);
        setError(null);
      }
    } catch (err) {
      if (current === generation.current) setError(err);
    } finally {
      if (current === generation.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  const setData = useCallback((update: T | ((old: T | undefined) => T)) => {
    setDataState((old) =>
      typeof update === 'function' ? (update as (o: T | undefined) => T)(old) : update,
    );
  }, []);

  return { data, error, loading, reload, setData };
}

/** Exécute une action (bouton) en suivant son état ; renvoie le message d'erreur éventuel. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async <T,>(action: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true);
    setError(null);
    try {
      return await action();
    } catch (err) {
      setError(errorMessage(err));
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, run, setError };
}

/**
 * Contenu d'une fenêtre du panel. Le `.window-content` d'EDP n'a aucun padding : chaque page EDP pose le sien
 * (`.upcoming-assignments-container` : padding 15px, gap 10px, colonne). Ce composant reprend ces valeurs
 * (`--edp-pad-card`, `--edp-gap-s`) pour tous les contenus du panel.
 */
export function PanelWindowBody({
  className = '',
  children,
  ...props
}: { className?: string; children: ReactNode } & Record<string, unknown>) {
  return (
    <WindowContent className={`panel-window-body ${className}`.trim()} {...props}>
      {children}
    </WindowContent>
  );
}

/**
 * Barre d'onglets + actions d'une fenêtre. Onglets (`Tabs` d'EDP) à gauche, retour à la ligne plutôt que
 * troncature ; actions à droite sur grand écran, en dessous (pleine largeur) sur petit écran.
 * Styles : `.panel-toolbar` (panel.css), surcharge limitée à ce conteneur.
 */
export function PanelToolbar({ tabs, actions }: { tabs: ReactNode; actions?: ReactNode }) {
  return (
    <div className="panel-toolbar">
      <div className="panel-toolbar-tabs">{tabs}</div>
      {actions && <div className="panel-toolbar-actions">{actions}</div>}
    </div>
  );
}

/** Zone de texte multiligne : bordure, rayon et police de `TextInput` d'EDP. */
export function PanelTextArea(props: ComponentProps<'textarea'>) {
  return (
    <textarea {...props} className={`panel-input panel-textarea ${props.className ?? ''}`.trim()} />
  );
}

/** Sélecteur de date natif : bordure, rayon et police de `TextInput` d'EDP. */
export function PanelDateInput(props: Omit<ComponentProps<'input'>, 'type'>) {
  return (
    <input
      {...props}
      type="date"
      className={`panel-input panel-date-input ${props.className ?? ''}`.trim()}
    />
  );
}

export function PanelLoading({ label = 'Chargement…' }: { label?: string }) {
  return (
    <div className="panel-loading" role="status" aria-label={label}>
      <LoadingAnimation />
    </div>
  );
}

export function PanelEmpty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="panel-empty">
      <EmptyStateIllustration className="panel-empty-illustration" />
      <p>{children}</p>
      {action}
    </div>
  );
}

export function PanelError({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (!error) return null;
  return (
    <div className="panel-error" role="alert">
      <p>{errorMessage(error)}</p>
      {onRetry && <Button onClick={onRetry}>Réessayer</Button>}
    </div>
  );
}

/** Message affiché quand une fonctionnalité n'est pas disponible (intégration non rattachée, panel verrouillé…). */
export function PanelNotice({
  title,
  children,
  to,
  linkLabel,
  icon,
  action,
}: {
  title: string;
  children: ReactNode;
  to?: string;
  linkLabel?: string;
  /** Remplace l'illustration d'état vide. */
  icon?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="panel-notice">
      {icon ?? <EmptyStateIllustration className="panel-empty-illustration" />}
      <h3>{title}</h3>
      <p>{children}</p>
      {to && (
        <Link className="button" to={to}>
          {linkLabel ?? 'Ouvrir les paramètres'}
        </Link>
      )}
      {action}
    </div>
  );
}

/**
 * Fenêtre modale du panel : la PopUp d'EDP (fermeture par Échap, clic à l'extérieur ou croix, focus
 * limité à la fenêtre), rendue dans <body> par un portal pour ne dépendre d'aucun conteneur de la page
 * (positionnement fixe, défilement, empilement). Largeur, hauteur avec défilement interne, croix toujours
 * visible et affichage en bottom sheet sur mobile : panel/floating.css (classe `panel-modal`).
 *
 * `dismissible={false}` : ni croix, ni clic à l'extérieur, ni Échap, ni glissement de la feuille sur mobile ;
 * seul un bouton du contenu ferme la fenêtre, en passant `closing` (animation de fermeture d'EDP, puis `onClose`).
 */
export function PanelModal({
  className = '',
  wide = false,
  dismissible = true,
  closing = false,
  onClose,
  children,
}: {
  className?: string;
  /** Variante large (60rem au lieu des 42,5rem d'EDP) pour les formulaires et la liste de créneaux. */
  wide?: boolean;
  dismissible?: boolean;
  /** Ferme la fenêtre avec l'animation d'EDP (`externalClosing` de la PopUp). */
  closing?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  // La PopUp d'EDP écoute Échap sur `document` : on l'arrête avant, à la capture sur `window`.
  useEffect(() => {
    if (dismissible) return;
    const stopEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') e.stopPropagation();
    };
    window.addEventListener('keydown', stopEscape, true);
    return () => window.removeEventListener('keydown', stopEscape, true);
  }, [dismissible]);

  return createPortal(
    <PopUp
      className={`panel-modal${wide ? ' panel-modal-wide' : ''} ${className}`.trim()}
      onClose={onClose}
      externalClosing={closing}
      {...(!dismissible && { defaultClosingCross: false, onClick: undefined })}
    >
      {children}
    </PopUp>,
    document.body,
  );
}

export function isApiError(err: unknown, code: string): boolean {
  return err instanceof ApiError && err.code === code;
}
