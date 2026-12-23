import { isValidTimeZone } from '../lib/time';

export interface UserSettings {
  timezone: string;
  dayStart: string;
  dayEnd: string;
  breaks: { start: string; end: string }[];
  lunchEnabled: boolean;
  lunchStart: string;
  lunchEnd: string;
  excludedDays: number[];
  minSlotMinutes: number;
  travelMinutes: number;
}

export const DEFAULT_SETTINGS: UserSettings = {
  timezone: 'Europe/Paris',
  dayStart: '08:00',
  dayEnd: '19:00',
  breaks: [],
  lunchEnabled: true,
  lunchStart: '12:00',
  lunchEnd: '13:30',
  excludedDays: [],
  minSlotMinutes: 30,
  travelMinutes: 30,
};

interface SettingsRow {
  timezone: string;
  day_start: string;
  day_end: string;
  breaks: string;
  lunch_enabled: number;
  lunch_start: string;
  lunch_end: string;
  excluded_days: string;
  min_slot_minutes: number;
  travel_minutes: number;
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
    lunchEnabled: row.lunch_enabled === 1,
    lunchStart: row.lunch_start,
    lunchEnd: row.lunch_end,
    excludedDays: parseJson(row.excluded_days, []),
    minSlotMinutes: row.min_slot_minutes,
    travelMinutes: row.travel_minutes,
  };
}

export async function saveSettings(db: D1Database, userId: string, s: UserSettings): Promise<void> {
  await db
    .prepare(
      `INSERT INTO user_settings (user_id, timezone, day_start, day_end, breaks, lunch_enabled, lunch_start, lunch_end, excluded_days, min_slot_minutes, travel_minutes, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id) DO UPDATE SET timezone = excluded.timezone, day_start = excluded.day_start,
         day_end = excluded.day_end, breaks = excluded.breaks, lunch_enabled = excluded.lunch_enabled,
         lunch_start = excluded.lunch_start, lunch_end = excluded.lunch_end, excluded_days = excluded.excluded_days,
         min_slot_minutes = excluded.min_slot_minutes, travel_minutes = excluded.travel_minutes,
         updated_at = excluded.updated_at`,
    )
    .bind(
      userId,
      s.timezone,
      s.dayStart,
      s.dayEnd,
      JSON.stringify(s.breaks),
      s.lunchEnabled ? 1 : 0,
      s.lunchStart,
      s.lunchEnd,
      JSON.stringify(s.excludedDays),
      s.minSlotMinutes,
      s.travelMinutes,
      new Date().toISOString(),
    )
    .run();
}
