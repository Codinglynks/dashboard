-- Pronote (intégration facultative). Un compte Pronote au plus par utilisateur Panel.
-- data_enc (AES-256-GCM, ENCRYPTION_KEY) : adresse de l'espace, identifiant, jeton de reconnexion
-- (« appareil » de l'application mobile, jamais le mot de passe), élèves et élève choisi.
-- session_enc : session Pronote en cours (clés AES, numéro d'ordre), réutilisée quelques minutes.
-- lock_until : verrou (ms) qui sérialise les appels, Pronote exigeant des requêtes numérotées dans l'ordre.
CREATE TABLE pronote_accounts (
  user_id     TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  subject     TEXT NOT NULL,
  label       TEXT,
  data_enc    TEXT NOT NULL,
  session_enc TEXT,
  lock_until  INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_pronote_subject ON pronote_accounts (subject);
