-- Annonces diffusées par un admin à tous les utilisateurs du panel, avec trois niveaux d'importance.
-- Le message est du texte brut (jamais interprété comme du HTML par le client).
CREATE TABLE announcements (
  id         TEXT PRIMARY KEY,
  title      TEXT NOT NULL,
  message    TEXT NOT NULL,
  level      TEXT NOT NULL DEFAULT 'info' CHECK (level IN ('info', 'important', 'urgent')),
  created_by TEXT REFERENCES users (id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  -- ISO 8601 (UTC) ; NULL = sans expiration
  expires_at TEXT,
  active     INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))
);
CREATE INDEX idx_announcements_active ON announcements (active, expires_at);

-- Lectures : une annonce fermée par un utilisateur ne lui est plus proposée. Supprimées avec l'annonce
-- ou avec le compte.
CREATE TABLE announcement_reads (
  announcement_id TEXT NOT NULL REFERENCES announcements (id) ON DELETE CASCADE,
  user_id         TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  read_at         TEXT NOT NULL,
  PRIMARY KEY (announcement_id, user_id)
);
CREATE INDEX idx_announcement_reads_user ON announcement_reads (user_id);
