-- Cache des réponses École Directe (lectures de l'interface), chiffré comme les notes (AES-256,
-- ENCRYPTION_KEY). Il évite d'attendre École Directe à chaque ouverture : voir services/ed-cache.ts.
CREATE TABLE ed_cache (
  user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  student_id TEXT NOT NULL,
  -- endpoint et paramètres, ex. `notes:` ou `messages:received:0:2026-2027`
  key        TEXT NOT NULL,
  -- JSON chiffré : la réponse filtrée renvoyée au navigateur
  data_enc   TEXT NOT NULL,
  fetched_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, student_id, key)
);
CREATE INDEX idx_ed_cache_fetched ON ed_cache (fetched_at);
