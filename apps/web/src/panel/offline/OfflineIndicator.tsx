/**
 * Indicateur hors ligne : notification d'EDP au changement d'état (« Hors ligne », « Connexion rétablie »)
 * et pastille discrète tant que les données affichées viennent de l'appareil, avec la date de la dernière
 * synchronisation et le nombre de modifications en attente d'envoi.
 */
import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { useEdp } from '../../edp/EdpProvider';
import { pendingCount, subscribeOutbox } from '../../edp/outbox';
import { fmtDateTime } from '../../format';
import { useCreateNotification } from '../../vendor/edp/components/generic/PopUps/Notification';
import { OfflineIcon } from '../icons';
import { useOffline } from './status';
import { useOfflineWarmup } from './warmup';
import './OfflineIndicator.css';

type AddNotification = (
  content: ReactNode,
  options: { customClass?: string; timer?: number | 'infinite' },
) => void;

export function OfflineIndicator() {
  const { offline, cachedAt } = useOffline();
  const pending = useSyncExternalStore(subscribeOutbox, () => pendingCount());
  const { timezone } = useEdp();
  const addNotification = (useCreateNotification as () => AddNotification | undefined)();
  const previous = useRef(offline);
  useOfflineWarmup();

  useEffect(() => {
    if (previous.current === offline) return;
    previous.current = offline;
    addNotification?.(
      offline ? (
        <p>
          <span className="emphasis">Vous êtes hors ligne.</span> Les données affichées sont celles
          enregistrées sur cet appareil lors de votre dernière connexion.
        </p>
      ) : (
        <p>
          <span className="emphasis">Connexion rétablie.</span> Vos données sont de nouveau à jour.
        </p>
      ),
      { timer: 5000 },
    );
  }, [offline, addNotification]);

  if (!offline) return null;
  const details = [
    cachedAt ? `données du ${fmtDateTime(cachedAt, timezone)}` : null,
    pending > 0 ? `${pending} modification${pending > 1 ? 's' : ''} en attente d’envoi` : null,
  ].filter(Boolean);

  return (
    <p className="offline-indicator" role="status">
      <OfflineIcon className="offline-indicator-icon" />
      <span className="offline-indicator-title">Hors ligne</span>
      {details.length > 0 && (
        <span className="offline-indicator-details">{details.join(' · ')}</span>
      )}
    </p>
  );
}
