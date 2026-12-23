-- Objectifs de moyenne (page Notes) : un par élève, période et matière, retrouvés sur tous les appareils du
-- compte. Supprimés avec le compte, ou en détachant École Directe ou Pronote.
CREATE TABLE grade_goals (
  user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  school     TEXT NOT NULL CHECK (school IN ('ecoledirecte', 'pronote')),
  student_id TEXT NOT NULL,
  -- Année scolaire et période, ex. `2026:A001`
  period     TEXT NOT NULL,
  subject    TEXT NOT NULL,
  -- JSON chiffré : moyenne visée et coefficient du prochain contrôle
  data_enc   TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, school, student_id, period, subject)
);
