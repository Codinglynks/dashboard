import { useCallback, useEffect, useRef, useState } from 'react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { ApiError, errorMessage } from './api';

export function Card({
  title,
  action,
  children,
  className = '',
}: {
  title?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`card ${className}`}>
      {(title || action) && (
        <header className="card-head">
          {title && <h2>{title}</h2>}
          {action && <div className="card-action">{action}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'ghost' | 'danger' | 'subtle';
  small?: boolean;
  busy?: boolean;
};

export function Button({
  variant = 'subtle',
  small,
  busy,
  className = '',
  children,
  ...rest
}: BtnProps) {
  return (
    <button
      {...rest}
      disabled={rest.disabled || busy}
      className={`btn btn-${variant} ${small ? 'btn-sm' : ''} ${className}`}
    >
      {busy ? '…' : children}
    </button>
  );
}

export function Badge({
  children,
  tone = 'neutral',
}: {
  children: ReactNode;
  tone?: 'neutral' | 'ok' | 'warn' | 'danger' | 'info';
}) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function Alert({
  tone = 'info',
  children,
  action,
}: {
  tone?: 'info' | 'warn' | 'danger' | 'ok';
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className={`alert alert-${tone}`} role={tone === 'danger' ? 'alert' : 'status'}>
      <div>{children}</div>
      {action}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}

export function Spinner() {
  return <div className="spinner" role="status" aria-label="Chargement" />;
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export interface Loadable<T> {
  data: T | null;
  error: ApiError | null;
  loading: boolean;
  reload: () => Promise<void>;
  setData: (d: T | null) => void;
}

/** Charge une ressource au montage ; `reload` la recharge. */
export function useLoad<T>(loader: () => Promise<T>, deps: unknown[] = []): Loadable<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(true);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setData(await loaderRef.current());
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'unknown', errorMessage(err)));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { data, error, loading, reload, setData };
}

/** Exécute une action asynchrone avec état d'occupation et message d'erreur. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true);
    setError(null);
    try {
      return await fn();
    } catch (err) {
      setError(errorMessage(err));
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, run, setError };
}

export function ErrorBox({
  error,
  onRetry,
}: {
  error: ApiError | string | null;
  onRetry?: () => void;
}) {
  if (!error) return null;
  const msg = typeof error === 'string' ? error : errorMessage(error);
  return (
    <Alert
      tone="danger"
      action={
        onRetry && (
          <Button small onClick={onRetry}>
            Réessayer
          </Button>
        )
      }
    >
      {msg}
    </Alert>
  );
}

/** Message adapté pour une section du tableau de bord indisponible. */
export function SectionError({
  code,
  connectTo = '/settings',
}: {
  code: string;
  connectTo?: string;
}) {
  if (code === 'google_not_connected') {
    return (
      <p className="empty">
        Non connecté. <a href={connectTo}>Activer dans les réglages</a>
      </p>
    );
  }
  if (code === 'google_reauth_required') {
    return (
      <p className="empty">
        Connexion expirée. <a href={connectTo}>Reconnecter Google</a>
      </p>
    );
  }
  return <p className="empty">Indisponible pour le moment.</p>;
}
