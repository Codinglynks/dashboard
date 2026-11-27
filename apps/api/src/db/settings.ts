import { isValidTimeZone } from '../lib/time';

export interface UserSettings {
  timezone: string;
  dayStart: string;
  dayEnd: string;
  breaks: { start: string; end: string }[];
  excludedDays: number[];
  minSlotMinutes: number;
}

export const DEFAULT_SETTINGS: UserSettings = {
  timezone: 'Europe/Paris',
  dayStart: '08:00',
  dayEnd: '19:00',
  breaks: [{ start: '12:00', end: '13:30' }],
  excludedDays: [],
  minSlotMinutes: 30,
};

interface SettingsRow {
  timezone: string;
  day_start: string;
  day_end: string;
  breaks: string;
  excluded_days: string;
  min_slot_minutes: number;
}

function parseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function getSettings(db: D1Database, userId: string): Promise<UserSettings> {
  const row = await db
    .prepare('SELECT * FROM user_settings WHERE user_id = ?')
    .bind(userId)
    .first<SettingsRow>();
  if (!row) return { ...DEFAULT_SETTINGS };
  return {
    timezone: isValidTimeZone(row.timezone) ? row.timezone : DEFAULT_SETTINGS.timezone,
    dayStart: row.day_start,
    dayEnd: row.day_end,
    breaks: parseJson(row.breaks, DEFAULT_SETTINGS.breaks),
    excludedDays: parseJson(row.excluded_days, []),
    minSlotMinutes: row.min_slot_minutes,
  };
}

export async function saveSettings(db: D1Database, userId: string, s: UserSettings): Promise<void> {
  await db
    .prepare(
      `INSERT INTO user_settings (user_id, timezone, day_start, day_end, breaks, excluded_days, min_slot_minutes, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id) DO UPDATE SET timezone = excluded.timezone, day_start = excluded.day_start,
         day_end = excluded.day_end, breaks = excluded.breaks, excluded_days = excluded.excluded_days,
         min_slot_minutes = excluded.min_slot_minutes, updated_at = excluded.updated_at`,
    )
    .bind(
      userId,
      s.timezone,
      s.dayStart,
      s.dayEnd,
      JSON.stringify(s.breaks),
      JSON.stringify(s.excludedDays),
      s.minSlotMinutes,
      new Date().toISOString(),
    )
    .run();
}
