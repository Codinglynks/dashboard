-- Gmail par conversations et par libellés. Toujours des MÉTADONNÉES uniquement, jamais le corps.
ALTER TABLE gmail_messages ADD COLUMN to_addr TEXT;
-- JSON : identifiants des libellés du message (ex. ["INBOX","UNREAD","Label_3"])
ALTER TABLE gmail_messages ADD COLUMN label_ids TEXT NOT NULL DEFAULT '[]';
ALTER TABLE gmail_messages ADD COLUMN has_attachments INTEGER NOT NULL DEFAULT 0;
-- Dernière lecture chez Google (ms) : les plus anciennes sont évincées du cache en premier.
ALTER TABLE gmail_messages ADD COLUMN cached_at INTEGER NOT NULL DEFAULT 0;
CREATE INDEX idx_gmail_user_thread ON gmail_messages (user_id, thread_id);

-- Libellés affichés comme des dossiers ; `synced_at` : dernière lecture des conversations du libellé.
CREATE TABLE gmail_labels (
  user_id   TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  id        TEXT NOT NULL,
  name      TEXT NOT NULL,
  type      TEXT NOT NULL CHECK (type IN ('system', 'user')),
  synced_at TEXT,
  PRIMARY KEY (user_id, id)
);

-- Les lignes existantes n'ont pas de libellés : le cache est relu entièrement à la prochaine synchro.
DELETE FROM gmail_messages;
UPDATE sync_state SET cursor = NULL, last_sync_at = NULL WHERE kind = 'gmail';
