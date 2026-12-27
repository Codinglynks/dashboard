/** Branche l'application Android sur Panel : retour, fichiers, impression, liens et notifications de mise à jour. */
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { App } from '@capacitor/app';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../edp/components';
import { useSession } from '../../session';
import { useNotify } from '../mail/useNotify';
import { closeTopLayer, handleBack, historyIndex } from './back';
import { interceptBlobLinks, saveBlob } from './files';
import { hasNativePush, isNativeApp, PanelApp, PanelPush, PanelUpdate } from './plugins';
import { interceptPrinting } from './print';
import { UPDATE_SECTION } from './update';

/** Page de l'application, comme celles qu'envoie l'API (`/app/-/grades`). */
export const isAppPage = (url: unknown): url is string =>
  typeof url === 'string' && url.startsWith('/app/');

/** Le temps de lire le nom du fichier et de toucher « Ouvrir ». */
const SAVED_NOTICE_MS = 6000;

/** Lien vers une page de Panel prévu pour un nouvel onglet : ouvert à côté, sans quitter l'écran en cours. */
function openNewTabOutside(event: MouseEvent): void {
  const link = (event.target as Element | null)?.closest?.<HTMLAnchorElement>('a[target="_blank"]');
  if (!link || link.origin !== location.origin) return;
  event.preventDefault();
  void PanelApp.openInBrowser({ url: link.href }).catch(() => undefined);
}

export function useNativeShell(): void {
  const navigate = useNavigate();
  const notify = useNotify();
  // `notify` change à chaque notification : les contenus `blob:` retenus ne doivent pas être perdus pour autant.
  const notifyRef = useRef(notify);
  useEffect(() => {
    notifyRef.current = notify;
  }, [notify]);
  const { user } = useSession();
  const [updateRequested, setUpdateRequested] = useState(false);

  useEffect(() => {
    if (!isNativeApp()) return;
    const back = App.addListener('backButton', ({ canGoBack }) =>
      handleBack({
        closeLayer: closeTopLayer,
        canGoBack,
        index: historyIndex(window.history.state),
        goBack: () => window.history.back(),
        exit: () => void App.exitApp(),
      }),
    );
    const open = PanelUpdate.addListener('open', () => setUpdateRequested(true));
    document.addEventListener('click', openNewTabOutside);
    return () => {
      void back.then((handle) => handle.remove());
      void open.then((handle) => handle.remove());
      document.removeEventListener('click', openNewTabOutside);
    };
  }, []);

  useEffect(() => {
    if (!isNativeApp()) return;
    const show = (content: ReactNode, timer?: number) => notifyRef.current(content, timer);
    const openFile = (id: string) =>
      void PanelApp.openFile({ id }).catch(() =>
        show('Aucune application ne peut ouvrir ce fichier.'),
      );
    const save = async (blob: Blob, name: string) => {
      try {
        const id = await saveBlob(PanelApp, blob, name);
        if (!id) return;
        show(
          <>
            <p>
              <span className="emphasis">Fichier enregistré</span>
              <br />
              {name}
            </p>
            <Button onClick={() => openFile(id)}>Ouvrir</Button>
          </>,
          SAVED_NOTICE_MS,
        );
      } catch {
        show('Le fichier n’a pas pu être enregistré.');
      }
    };
    const stopFiles = interceptBlobLinks((blob, name) => void save(blob, name));
    const stopPrinting = interceptPrinting(PanelApp, () =>
      show('L’impression n’a pas pu être lancée.'),
    );
    return () => {
      stopFiles();
      stopPrinting();
    };
  }, []);

  // Alerte touchée. L'intention qui ouvre l'application peut venir d'ailleurs : seule une page de Panel est suivie.
  useEffect(() => {
    if (!isNativeApp() || !hasNativePush()) return;
    const open = PanelPush.addListener('open', ({ url }) => {
      if (isAppPage(url)) navigate(url);
    });
    return () => void open.then((handle) => handle.remove());
  }, [navigate]);

  // Notification touchée sans être connecté : l'écran s'ouvre après la connexion.
  useEffect(() => {
    if (!updateRequested || !user) return;
    setUpdateRequested(false);
    navigate(`/app/0/settings/${UPDATE_SECTION}`);
  }, [navigate, updateRequested, user]);
}
