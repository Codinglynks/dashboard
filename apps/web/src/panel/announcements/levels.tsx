import type { AnnouncementLevel } from '@panel/shared';

/** Libellés des niveaux : le niveau se lit toujours en toutes lettres, jamais par la seule couleur. */
export const LEVEL_LABEL: Record<AnnouncementLevel, string> = {
  info: 'Information',
  important: 'Important',
  urgent: 'Urgent',
};

/**
 * Badge du niveau : l'échelle des priorités des tâches du panel, elle-même celle d'EDP (`.panel-priority`
 * neutre ; `-high` : `--background-color-warning-1`, comme `.panel-badge-high` ; `-urgent` : le rouge
 * `--background-color-soft-error` de `.interrogation-alert`, le badge « évaluation » du Cahier de textes).
 */
export const LEVEL_BADGE: Record<AnnouncementLevel, string> = {
  info: 'panel-priority',
  important: 'panel-priority panel-priority-high',
  urgent: 'panel-priority panel-priority-urgent',
};

export function LevelBadge({ level }: { level: AnnouncementLevel }) {
  return <span className={LEVEL_BADGE[level]}>{LEVEL_LABEL[level]}</span>;
}
