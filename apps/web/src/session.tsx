import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import type { SessionInfo, SessionUser } from '@panel/shared';
import { api, isOfflineError, onPrivacyRefused, setCsrfToken } from './api';
import { setOutboxUser } from './edp/outbox';
import { clearOfflineData } from './panel/offline/register';

interface SessionState {
  loading: boolean;
  user: SessionUser | null;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
  /** Raison d'une déconnexion automatique (code d'erreur affiché par la page de connexion), ou null. */
  logoutReason: string | null;
  /** Met à jour l'utilisateur de la session sans la recharger (état de l'assistant, page d'accueil). */
  updateUser: (patch: Partial<SessionUser>) => void;
}

const Ctx = createContext<SessionState | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [logoutReason, setLogoutReason] = useState<string | null>(null);
  const userRef = useRef(user);
  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const refresh = useCallback(async () => {
    try {
      const s = await api.get<SessionInfo>('/api/auth/session');
      setCsrfToken(s.csrfToken);
      setUser(s.authenticated ? (s.user ?? null) : null);
      if (s.authenticated) setLogoutReason(null);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  const updateUser = useCallback((patch: Partial<SessionUser>) => {
    setUser((current) => (current ? { ...current, ...patch } : current));
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/api/auth/logout');
    } catch (err) {
      // Hors ligne : les données enregistrées sur l'appareil sont tout de même effacées.
      if (!isOfflineError(err)) throw err;
    } finally {
      setCsrfToken(null);
      await clearOfflineData();
      await refresh();
    }
  }, [refresh]);

  // Politique de confidentialité non acceptée alors que la session la croyait acceptée (nouvelle version
  // publiée pendant que l'application était ouverte) : on déconnecte, elle sera demandée à la reconnexion.
  useEffect(() => {
    let pending = false;
    onPrivacyRefused(() => {
      if (pending || !userRef.current || userRef.current.privacyAccepted === false) return;
      pending = true;
      setLogoutReason('privacy_not_accepted');
      void logout()
        .catch(() => undefined)
        .finally(() => {
          pending = false;
        });
    });
    return () => onPrivacyRefused(null);
  }, [logout]);

  // File des actions hors ligne (cahier de textes) : propre à chaque compte.
  useEffect(() => setOutboxUser(user?.id ?? null), [user?.id]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const value = useMemo(
    () => ({ loading, user, refresh, logout, logoutReason, updateUser }),
    [loading, user, refresh, logout, logoutReason, updateUser],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): SessionState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSession doit être utilisé dans <SessionProvider>');
  return v;
}
