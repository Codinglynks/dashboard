/**
 * Briques communes des pages du panel, dans le style d'EDP : chargement, état vide, erreur, et hook de
 * chargement de données. Les fenêtres elles-mêmes sont les composants Window d'EDP.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { ApiError, errorMessage } from '../api';
import { Button, EmptyStateIllustration, LoadingAnimation, PopUp } from '../edp/components';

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

/** Message affiché quand une fonctionnalité n'est pas disponible (intégration non rattachée…). */
export function PanelNotice({
  title,
  children,
  to,
  linkLabel,
}: {
  title: string;
  children: ReactNode;
  to?: string;
  linkLabel?: string;
}) {
  return (
    <div className="panel-notice">
      <EmptyStateIllustration className="panel-empty-illustration" />
      <h3>{title}</h3>
      <p>{children}</p>
      {to && (
        <Link className="button" to={to}>
          {linkLabel ?? 'Ouvrir les paramètres'}
        </Link>
      )}
    </div>
  );
}

/**
 * Fenêtre modale du panel : la PopUp d'EDP (fermeture par Échap, clic à l'extérieur ou croix, focus
 * limité à la fenêtre), rendue dans <body> par un portal pour ne dépendre d'aucun conteneur de la page
 * (positionnement fixe, défilement, empilement). Largeur, hauteur avec défilement interne, croix toujours
 * visible et affichage en bottom sheet sur mobile : panel/floating.css (classe `panel-modal`).
 */
export function PanelModal({
  className = '',
  onClose,
  children,
}: {
  className?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return createPortal(
    <PopUp className={`panel-modal ${className}`.trim()} onClose={onClose}>
      {children}
    </PopUp>,
    document.body,
  );
}

export function isApiError(err: unknown, code: string): boolean {
  return err instanceof ApiError && err.code === code;
}
