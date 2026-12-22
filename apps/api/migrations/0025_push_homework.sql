-- Alerte « Nouveaux devoirs », active par défaut comme les autres. Les devoirs déjà connus sont gardés dans
-- `sync_state.meta` : la première synchro sert de point de départ, sans rien annoncer.
ALTER TABLE push_settings ADD COLUMN homework INTEGER NOT NULL DEFAULT 1 CHECK (homework IN (0, 1));
