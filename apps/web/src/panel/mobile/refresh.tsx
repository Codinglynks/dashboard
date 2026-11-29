/**
 * Registre de l'action « actualiser » de la page courante, utilisée par le geste de tirer pour rafraîchir et par
 * l'entrée « Actualiser » de la feuille « Plus » (le geste n'est jamais le seul moyen).
 * Une page déclare son action avec `useRefreshHandler(fn)` ; elle est retirée au démontage.
 */
import { createContext, useContext, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';

type Handler = () => Promise<unknown> | unknown;

interface Store {
  get: () => Handler | null;
  set: (fn: Handler | null) => void;
  subscribe: (listener: () => void) => () => void;
}

function createStore(): Store {
  let current: Handler | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    set: (fn) => {
      current = fn;
      listeners.forEach((l) => l());
    },
    subscribe: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

const RefreshContext = createContext<Store | null>(null);

export function RefreshProvider({ children }: { children: ReactNode }) {
  const store = useMemo(createStore, []);
  return <RefreshContext.Provider value={store}>{children}</RefreshContext.Provider>;
}

/** Déclare l'action d'actualisation de la page (la dernière version de `fn` est toujours utilisée). */
export function useRefreshHandler(fn: Handler): void {
  const store = useContext(RefreshContext);
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => {
    if (!store) return;
    const handler: Handler = () => latest.current();
    store.set(handler);
    return () => {
      if (store.get() === handler) store.set(null);
    };
  }, [store]);
}

/** Pour déclarer une action sous condition (un hook ne peut pas être conditionnel). */
export function RefreshRegistrar({ fn }: { fn: Handler }) {
  useRefreshHandler(fn);
  return null;
}

/** Action d'actualisation de la page courante (`null` si la page n'en déclare pas). */
export function useRefreshAction(): Handler | null {
  const store = useContext(RefreshContext);
  return useSyncExternalStore(
    (l) => store?.subscribe(l) ?? (() => undefined),
    () => store?.get() ?? null,
  );
}
