import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { SessionInfo, SessionUser } from '@panel/shared';
import { api, isOfflineError, onAccessRefused, setCsrfToken } from './api';
import { setOutboxUser } from './edp/outbox';
import { clearOfflineData } from './panel/offline/register';
import { releasePushDevice } from './panel/push/device';

interface SessionState {
  loading: boolean;
  user: SessionUser | null;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
  /** Met à jour l'utilisateur de la session sans la recharger (état de l'assistant, page d'accueil). */
  updateUser: (patch: Partial<SessionUser>) => void;
}

const Ctx = createContext<SessionState | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<SessionUser | null>(null);

  const refresh = useCallback(async () => {
    try {
      const s = await api.get<SessionInfo>('/api/auth/session');
      setCsrfToken(s.csrfToken);
      setUser(s.authenticated ? (s.user ?? null) : null);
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
      await Promise.all([clearOfflineData(), releasePushDevice()]);
      await refresh();
    }
  }, [refresh]);

  // Changement survenu pendant que l'application est ouverte : nouvelle version de la politique, compte passé
  // administrateur sans double authentification, panel Admin reverrouillé.
  useEffect(() => {
    onAccessRefused((code) => {
      if (code === 'privacy_not_accepted') updateUser({ privacyAccepted: false });
      else if (code === 'totp_setup_required') updateUser({ totpSetupRequired: true });
      else updateUser({ adminUnlockSeconds: 0, adminUnlockedByDevice: false });
    });
    return () => onAccessRefused(null);
  }, [updateUser]);

  // Le panel Admin se reverrouille de lui-même à la fin du délai.
  const adminUnlockSeconds = user?.adminUnlockSeconds ?? 0;
  useEffect(() => {
    if (adminUnlockSeconds <= 0) return;
    const timer = setTimeout(
      () => updateUser({ adminUnlockSeconds: 0 }),
      adminUnlockSeconds * 1000,
    );
    return () => clearTimeout(timer);
  }, [adminUnlockSeconds, updateUser]);

  // File des actions hors ligne (cahier de textes) : propre à chaque compte.
  useEffect(() => setOutboxUser(user?.id ?? null), [user?.id]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const value = useMemo(
    () => ({ loading, user, refresh, logout, updateUser }),
    [loading, user, refresh, logout, updateUser],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): SessionState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSession doit être utilisé dans <SessionProvider>');
  return v;
}
