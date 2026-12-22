-- Mails à répondre. Signaux calculés à la lecture des en-têtes (JSON) : rôle du destinataire, nombre de
-- destinataires, envoi automatique, question, demande. Ni l'extrait ni les adresses ne sont enregistrés.
ALTER TABLE gmail_messages ADD COLUMN reply_signals TEXT;

-- Avis par message : celui de l'IA et « Pas de réponse à donner ». Un nouveau message du fil repart de zéro.
CREATE TABLE gmail_replies (
  user_id     TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  message_id  TEXT NOT NULL,
  analyzed    INTEGER NOT NULL DEFAULT 0,
  -- NULL : l'IA n'a pas donné d'avis exploitable, les règles s'appliquent
  needs_reply INTEGER,
  minutes     INTEGER,
  due_date    TEXT,
  dismissed   INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  PRIMARY KEY (user_id, message_id)
);

-- IA reliée par l'utilisateur ; `key_enc` : clé API chiffrée (AES-256-GCM).
CREATE TABLE ai_settings (
  user_id     TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  provider    TEXT NOT NULL,
  model       TEXT NOT NULL,
  key_enc     TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'ok' CHECK (status IN ('ok', 'invalid_key', 'quota', 'error')),
  -- Prochaine analyse possible (ms) : verrou pendant une analyse, délai après une erreur
  next_run_at INTEGER NOT NULL DEFAULT 0,
  last_run_at INTEGER NOT NULL DEFAULT 0,
  updated_at  TEXT NOT NULL
);

-- Les lignes existantes n'ont pas de signaux : le cache est relu entièrement à la prochaine synchro.
UPDATE sync_state SET cursor = NULL, last_sync_at = NULL WHERE kind = 'gmail';
