import {
  announcementRank,
  type AdminAnnouncementDto,
  type AnnouncementDto,
  type AnnouncementLevel,
  type AnnouncementStatus,
} from '@panel/shared';

/** Annonces expirées depuis plus longtemps que ce délai : supprimées par le cron de purge. */
export const ANNOUNCEMENT_RETENTION_DAYS = 30;

export interface AnnouncementRow {
  id: string;
  title: string;
  message: string;
  level: AnnouncementLevel;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  expires_at: string | null;
  active: number;
}

/** Tri SQL des niveaux : « urgent », puis « important », puis « info ». */
export const LEVEL_ORDER_SQL = "CASE level WHEN 'urgent' THEN 0 WHEN 'important' THEN 1 ELSE 2 END";

export function announcementStatus(row: AnnouncementRow, nowIso: string): AnnouncementStatus {
  if (row.active !== 1) return 'inactive';
  if (row.expires_at !== null && row.expires_at <= nowIso) return 'expired';
  return 'active';
}

export function toAnnouncementDto(row: AnnouncementRow): AnnouncementDto {
  return {
    id: row.id,
    title: row.title,
    message: row.message,
    level: row.level,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    expiresAt: row.expires_at,
  };
}

const STATUS_RANK: Record<AnnouncementStatus, number> = { active: 0, expired: 1, inactive: 2 };

/** Ordre de la liste d'administration : actives d'abord, puis par niveau, puis de la plus récente. */
export function compareAdminAnnouncements(
  a: AdminAnnouncementDto,
  b: AdminAnnouncementDto,
): number {
  return (
    STATUS_RANK[a.status] - STATUS_RANK[b.status] ||
    announcementRank(a.level) - announcementRank(b.level) ||
    b.createdAt.localeCompare(a.createdAt)
  );
}

/** Liste visible par un utilisateur : non lues (triées) et urgentes actives (bandeau). */
export async function listUserAnnouncements(
  db: D1Database,
  userId: string,
  nowIso: string,
): Promise<{ unread: AnnouncementDto[]; urgent: AnnouncementDto[] }> {
  const rows = await db
    .prepare(
      `SELECT a.*, r.read_at FROM announcements a
         LEFT JOIN announcement_reads r ON r.announcement_id = a.id AND r.user_id = ?
        WHERE a.active = 1 AND (a.expires_at IS NULL OR a.expires_at > ?)
        ORDER BY ${LEVEL_ORDER_SQL}, a.created_at DESC`,
    )
    .bind(userId, nowIso)
    .all<AnnouncementRow & { read_at: string | null }>();
  return {
    unread: rows.results.filter((r) => r.read_at === null).map(toAnnouncementDto),
    urgent: rows.results.filter((r) => r.level === 'urgent').map(toAnnouncementDto),
  };
}
