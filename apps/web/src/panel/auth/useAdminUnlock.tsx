/**
 * Verrou du panel Admin : `requestUnlock()` demande l'empreinte ou le code de l'appareil de confiance, sinon ouvre la fenêtre
 * du code TOTP ; elle se résout à true une fois le panel ouvert, à false si la fenêtre est fermée. Le déverrouillage suit la
 * session (voir session.tsx) ; obtenu avec un appareil de confiance, il s'arrête dès qu'on quitte la page ou qu'elle passe à
 * l'arrière-plan.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { api } from '../../api';
import { useSession } from '../../session';
import { TotpCodePopUp } from './TotpPopUp';
import { canTrustDevice, rememberedDevice, unlockWithDevice } from './trustedDevice';

export function useAdminUnlock(): {
  unlocked: boolean;
  /** Appareil de confiance : le panel s'ouvre sans code. */
  trusted: boolean;
  requestUnlock: () => Promise<boolean>;
  unlockPopUp: ReactNode;
} {
  const { user, updateUser } = useSession();
  const [request, setRequest] = useState<{ resolve: (unlocked: boolean) => void } | null>(null);
  const hasDevice = user?.hasTrustedDevice ?? false;
  const trusted = hasDevice && rememberedDevice() !== null;
  const byDevice = user?.adminUnlockedByDevice ?? false;
  // Reste d'une ouverture précédente (page rechargée ou fermée brutalement) : à refermer avant d'afficher quoi que ce soit.
  const [stale, setStale] = useState(byDevice);

  const lock = useCallback(() => {
    updateUser({ adminUnlockSeconds: 0, adminUnlockedByDevice: false });
    // Sans réseau, l'API referme d'elle-même à la fin du délai.
    return api.post('/api/admin/lock').catch(() => undefined);
  }, [updateUser]);

  const mounted = useRef(false);
  const openWithDevice = useCallback(
    async (deviceId?: string) => {
      const { adminUnlockSeconds } = await unlockWithDevice(deviceId);
      // Page quittée pendant la demande : rien ne doit rester ouvert.
      if (mounted.current) updateUser({ adminUnlockSeconds, adminUnlockedByDevice: true });
      else await lock();
    },
    [lock, updateUser],
  );

  const requestUnlock = useCallback(async () => {
    const deviceId = hasDevice ? rememberedDevice() : null;
    if (deviceId) {
      try {
        await openWithDevice(deviceId);
        return true;
      } catch {
        // Annulé ou impossible : le code TOTP prend le relais.
      }
    }
    return new Promise<boolean>((resolve) => {
      setRequest((previous) => {
        previous?.resolve(false);
        return { resolve };
      });
    });
  }, [hasDevice, openWithDevice]);

  const openedByDevice = useRef(false);
  useEffect(() => {
    openedByDevice.current = byDevice && !stale;
  }, [byDevice, stale]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (openedByDevice.current) void lock();
    };
  }, [lock]);

  // Ouverture de la page : l'empreinte ou le code de l'appareil est demandé aussitôt.
  const opening = useRef({ stale, unlocked: (user?.adminUnlockSeconds ?? 0) > 0, trusted });
  useEffect(() => {
    const { stale: toLock, unlocked, trusted: ask } = opening.current;
    void (async () => {
      if (toLock) {
        await lock();
        setStale(false);
      }
      const deviceId = rememberedDevice();
      if (ask && deviceId && (toLock || !unlocked)) {
        await openWithDevice(deviceId).catch(() => undefined);
      }
    })();
  }, [lock, openWithDevice]);

  // Autre application ou autre onglet : le panel se referme, et l'appareil est redemandé au retour.
  useEffect(() => {
    let locking: Promise<unknown> | null = null;
    const onVisibilityChange = () => {
      if (document.hidden) {
        if (openedByDevice.current) locking = lock();
        return;
      }
      const deviceId = rememberedDevice();
      if (!locking || !deviceId) return;
      const locked = locking;
      locking = null;
      void locked.then(() => openWithDevice(deviceId)).catch(() => undefined);
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [lock, openWithDevice]);

  const settle = (unlocked: boolean) => {
    request?.resolve(unlocked);
    setRequest(null);
  };

  const [canUseDevice, setCanUseDevice] = useState(false);
  useEffect(() => {
    if (hasDevice) void canTrustDevice().then(setCanUseDevice);
  }, [hasDevice]);

  return {
    unlocked: !stale && (user?.adminUnlockSeconds ?? 0) > 0,
    trusted,
    requestUnlock,
    unlockPopUp: request && (
      <TotpCodePopUp
        onClose={() => settle(false)}
        onSubmit={async (code) => {
          const res = await api.post<{ adminUnlockSeconds: number }>('/api/admin/unlock', { code });
          updateUser({ adminUnlockSeconds: res.adminUnlockSeconds, adminUnlockedByDevice: false });
          settle(true);
        }}
        onUseDevice={
          hasDevice && canUseDevice
            ? async () => {
                await openWithDevice();
                settle(true);
              }
            : undefined
        }
      />
    ),
  };
}
