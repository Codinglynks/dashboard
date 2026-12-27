/**
 * Annonces des admins, côté utilisateur :
 *  - à l'ouverture de l'application, les annonces non lues s'affichent l'une après l'autre dans la PopUp d'EDP
 *    (bottom sheet sous 767,98px), « Urgent » d'abord, puis « Important », puis « Information » ; fermer une
 *    annonce la marque comme lue ;
 *  - une annonce « Urgent » ne se ferme que par « J'ai compris » (ni croix, ni clic à côté, ni Échap, ni
 *    glissement) ; tant qu'elle est active, elle reste en bandeau en haut de l'application, avec la matière de la
 *    notification d'avertissement persistante d'EDP (`.pop-up-notification.extension-warning`).
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { AnnouncementDto, AnnouncementsResponse } from '@panel/shared';
import { api } from '../../api';
import { useEdp } from '../../edp/EdpProvider';
import { Button } from '../../edp/components';
import { fmtDateTime } from '../../format';
import { useTour } from '../onboarding/TourContext';
import { PanelModal } from '../ui';
import { LEVEL_LABEL, LevelBadge } from './levels';
import './announcements.css';

function AnnouncementPopUp({
  announcement,
  position,
  onClose,
}: {
  announcement: AnnouncementDto;
  /** « 1 sur 3 » quand plusieurs annonces attendent. */
  position: { index: number; total: number } | null;
  onClose: () => void;
}) {
  const [closing, setClosing] = useState(false);
  const urgent = announcement.level === 'urgent';
  const { timezone } = useEdp();
  const more = position !== null && position.index < position.total;
  return (
    <PanelModal
      className={`panel-announcement panel-announcement-${announcement.level}`}
      dismissible={!urgent}
      closing={closing}
      onClose={onClose}
    >
      <div className="panel-announcement-header">
        <LevelBadge level={announcement.level} />
        {position && (
          <span className="add-date">
            Annonce {position.index} sur {position.total}
          </span>
        )}
      </div>
      <h2>{announcement.title}</h2>
      <span className="add-date">Publiée le {fmtDateTime(announcement.createdAt, timezone)}</span>
      <p className="panel-announcement-message">{announcement.message}</p>
      <div className="panel-pop-up-buttons">
        <Button autoFocus onClick={() => setClosing(true)}>
          {urgent ? 'J’ai compris' : more ? 'Suivante' : 'Fermer'}
        </Button>
      </div>
    </PanelModal>
  );
}

/** Bandeau des annonces « Urgent » actives, en haut de l'application (entre le header et le contenu). */
function UrgentBanner({
  announcements,
  onOpen,
}: {
  announcements: AnnouncementDto[];
  onOpen: (a: AnnouncementDto) => void;
}) {
  const [app, setApp] = useState<HTMLElement | null>(null);
  // `#app` est rendu par le header d'EDP, monté avant ce composant.
  useEffect(() => setApp(document.getElementById('app')), []);
  if (!app || announcements.length === 0) return null;
  return createPortal(
    <section className="panel-announcement-banner" aria-label="Annonces urgentes">
      {announcements.map((a) => (
        <button
          key={a.id}
          type="button"
          className="pop-up-notification extension-warning panel-announcement-banner-item"
          onClick={() => onOpen(a)}
        >
          <span className="emphasis">
            {LEVEL_LABEL.urgent} · {a.title}
          </span>
          <span className="panel-announcement-banner-message">{a.message}</span>
        </button>
      ))}
    </section>,
    app,
  );
}

/** `children` : pop-up affichée ensuite (patch notes), une fois les annonces fermées. */
export function AnnouncementsHost({ children }: { children?: ReactNode }) {
  const tour = useTour();
  const [data, setData] = useState<AnnouncementsResponse | null>(null);
  // Annonce rouverte depuis le bandeau (déjà lue : rien n'est enregistré en la fermant).
  const [reopened, setReopened] = useState<AnnouncementDto | null>(null);
  const [shown, setShown] = useState(0);
  const [checked, setChecked] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api.get<AnnouncementsResponse>('/api/announcements'));
    } catch {
      // Hors ligne ou serveur injoignable : les annonces attendront la prochaine ouverture.
    }
    setChecked(true);
  }, []);

  useEffect(() => {
    void load();
    // Retour sur l'application : nouvelles annonces, bandeau à jour (annonce expirée ou désactivée).
    const onVisible = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [load]);

  // Une annonce « Urgent » qui expire pendant que l'application est ouverte quitte le bandeau.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  const urgent = (data?.urgent ?? []).filter((a) => !a.expiresAt || Date.parse(a.expiresAt) > now);

  const queue = data?.unread ?? [];
  const current = queue[0];
  const markRead = (a: AnnouncementDto) => {
    setData((d) => d && { ...d, unread: d.unread.filter((x) => x.id !== a.id) });
    setShown((n) => n + 1);
    void api.post(`/api/announcements/${a.id}/read`).catch(() => undefined);
  };

  return (
    <>
      <UrgentBanner announcements={urgent} onOpen={setReopened} />
      {/* Pas pendant la visite guidée : elle pointe des éléments de la page. */}
      {current && !reopened && !tour.active && (
        <AnnouncementPopUp
          key={current.id}
          announcement={current}
          position={
            queue.length + shown > 1 ? { index: shown + 1, total: queue.length + shown } : null
          }
          onClose={() => markRead(current)}
        />
      )}
      {reopened && (
        <AnnouncementPopUp
          key={`reopened-${reopened.id}`}
          announcement={reopened}
          position={null}
          onClose={() => setReopened(null)}
        />
      )}
      {checked && !current && !reopened && children}
    </>
  );
}
