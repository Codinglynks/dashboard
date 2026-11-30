-- Pause déjeuner personnelle, retirée des créneaux libres (en plus des pauses libres `breaks`).
-- Les comptes qui avaient supprimé toutes leurs pauses gardent un agenda sans déjeuner.
ALTER TABLE user_settings ADD COLUMN lunch_enabled INTEGER NOT NULL DEFAULT 1 CHECK (lunch_enabled IN (0, 1));
ALTER TABLE user_settings ADD COLUMN lunch_start TEXT NOT NULL DEFAULT '12:00';
ALTER TABLE user_settings ADD COLUMN lunch_end TEXT NOT NULL DEFAULT '13:30';
UPDATE user_settings SET lunch_enabled = 0 WHERE breaks = '[]';
