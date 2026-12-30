-- Appareils de confiance : ouvrent le panel Admin avec l'empreinte ou le code de l'appareil (WebAuthn, clé publique seule).
CREATE TABLE trusted_devices (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- Domaine pour lequel la clé a été créée : elle ne signe pour aucun autre.
  rp_id         TEXT NOT NULL,
  credential_id TEXT NOT NULL UNIQUE,
  public_key    TEXT NOT NULL,
  counter       INTEGER NOT NULL DEFAULT 0,
  name          TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  last_used_at  TEXT
);
CREATE INDEX idx_trusted_devices_user ON trusted_devices (user_id);

-- Défis à usage unique, liés à la session et à l'opération qui les a demandés.
CREATE TABLE trusted_device_challenges (
  challenge_hash TEXT PRIMARY KEY,
  session_id     TEXT NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
  purpose        TEXT NOT NULL CHECK (purpose IN ('create', 'unlock')),
  expires_at_ts  INTEGER NOT NULL
);

-- Appareil qui a déverrouillé le panel Admin dans cette session ; vide après un code TOTP.
ALTER TABLE sessions ADD COLUMN admin_unlock_device_id TEXT;
