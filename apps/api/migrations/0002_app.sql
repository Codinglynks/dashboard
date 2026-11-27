-- 0002 : données métier. TOUTES les tables portent un user_id et chaque requête filtre dessus.

CREATE TABLE user_settings (
  user_id           TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  timezone          TEXT NOT NULL DEFAULT 'Europe/Paris',
  day_start         TEXT NOT NULL DEFAULT '08:00',
  day_end           TEXT NOT NULL DEFAULT '19:00',
  -- JSON : [{"start":"12:00","end":"13:30"}]
  breaks            TEXT NOT NULL DEFAULT '[{"start":"12:00","end":"13:30"}]',
  -- JSON : jours exclus (0 = dimanche … 6 = samedi)
  excluded_days     TEXT NOT NULL DEFAULT '[]',
  min_slot_minutes  INTEGER NOT NULL DEFAULT 30,
  updated_at        TEXT NOT NULL
);

CREATE TABLE tasks (
  id                TEXT PRIMARY KEY,
  user_id           TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  title             TEXT NOT NULL,
  description       TEXT,
  estimated_minutes INTEGER,
  priority          TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  due_at            TEXT,
  status            TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'done')),
  source            TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'ecoledirecte', 'gmail')),
  source_ref        TEXT,
  source_url        TEXT,
  -- créneau planifié : renseigné seulement après une action explicite de l'utilisateur
  scheduled_start   TEXT,
  scheduled_end     TEXT,
  calendar_event_id TEXT,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  completed_at      TEXT
);
CREATE INDEX idx_tasks_user_status ON tasks (user_id, status, due_at);
-- Dédoublonnage des imports (devoirs École Directe, mails).
CREATE UNIQUE INDEX idx_tasks_source ON tasks (user_id, source, source_ref) WHERE source_ref IS NOT NULL;

CREATE TABLE ed_grades (
  user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  ref        TEXT NOT NULL,
  student_id TEXT NOT NULL,
  subject    TEXT NOT NULL,
  title      TEXT,
  date       TEXT,
  value      TEXT,
  out_of     TEXT,
  coef       TEXT,
  class_avg  TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, ref)
);
CREATE INDEX idx_ed_grades_date ON ed_grades (user_id, date);

-- État de synchronisation par utilisateur et par source (cursor = historyId Gmail).
CREATE TABLE sync_state (
  user_id      TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind         TEXT NOT NULL CHECK (kind IN ('ecoledirecte', 'gmail')),
  last_sync_at TEXT,
  last_status  TEXT CHECK (last_status IN ('ok', 'error')),
  last_error   TEXT,
  cursor       TEXT,
  -- JSON non sensible (ex. nombre total de mails non lus)
  meta         TEXT,
  PRIMARY KEY (user_id, kind)
);

-- Cache de MÉTADONNÉES Gmail uniquement (expéditeur, objet, date, non lu). Jamais le corps.
CREATE TABLE gmail_messages (
  user_id   TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  id        TEXT NOT NULL,
  thread_id TEXT,
  from_name TEXT,
  from_addr TEXT,
  subject   TEXT,
  date_ts   INTEGER,
  unread    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, id)
);
CREATE INDEX idx_gmail_user_date ON gmail_messages (user_id, date_ts DESC);
