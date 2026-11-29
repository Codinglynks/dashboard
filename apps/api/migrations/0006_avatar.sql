-- Photo de profil du panel, stockée par l'API (et non chez un service externe).
--
-- Une ligne par compte, au plus. L'image est recadrée et réduite côté navigateur (256 px, JPEG) puis vérifiée
-- par l'API (type déclaré, signature du fichier, taille). `updated_at` sert de version : il est repris dans l'URL
-- de l'image (`?v=…`) pour que le navigateur ne garde pas l'ancienne photo après un changement.
CREATE TABLE user_avatars (
  user_id    TEXT PRIMARY KEY REFERENCES users(id),
  mime       TEXT NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
  data       BLOB NOT NULL,
  updated_at TEXT NOT NULL
);
