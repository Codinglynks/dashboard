-- Plans de révision : les séances sont des tâches (`tasks.plan_id`). Un contrôle n'a qu'un plan par utilisateur,
-- une seconde demande rouvre le premier. Rien d'autre que la matière et la date du contrôle n'est enregistré.
CREATE TABLE revision_plans (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- Contrôle concerné (`{élève}:{idDevoir}`, `pronote:{élève}:{idDevoir}`)
  homework_ref TEXT NOT NULL,
  subject TEXT NOT NULL,
  exam_date TEXT NOT NULL,
  -- Changement du contrôle pour lequel l'utilisateur garde son plan tel quel
  dismissed_change TEXT,
  -- Dernière lecture des séances dans Google Agenda (ms)
  calendar_checked_at INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_revision_plans_homework ON revision_plans (user_id, homework_ref);

ALTER TABLE tasks ADD COLUMN plan_id TEXT REFERENCES revision_plans(id) ON DELETE CASCADE;
-- Séance dans Google Agenda : à envoyer, à jour, ou supprimée dans Panel et pas encore dans Google. NULL : Panel seul.
ALTER TABLE tasks ADD COLUMN calendar_state TEXT CHECK (calendar_state IN ('pending', 'synced', 'removing'));
CREATE INDEX idx_tasks_plan ON tasks (plan_id) WHERE plan_id IS NOT NULL;
