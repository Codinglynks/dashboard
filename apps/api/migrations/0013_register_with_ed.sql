-- Création de compte par invitation directement avec École Directe : nouvel usage « register » des étapes
-- intermédiaires (QCM). SQLite ne modifie pas une contrainte CHECK : la table, éphémère (5 min), est recréée.
DROP TABLE login_challenges;

CREATE TABLE login_challenges (
  id            TEXT PRIMARY KEY,
  kind          TEXT NOT NULL CHECK (kind IN ('totp', 'ecoledirecte')),
  purpose       TEXT NOT NULL CHECK (purpose IN ('login', 'link', 'register')),
  user_id       TEXT REFERENCES users (id) ON DELETE CASCADE,
  data_enc      TEXT,
  attempts      INTEGER NOT NULL DEFAULT 0,
  created_at_ts INTEGER NOT NULL,
  expires_at_ts INTEGER NOT NULL
);
