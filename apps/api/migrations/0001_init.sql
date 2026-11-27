-- 0001 : comptes, identités, sessions, anti-abus, invitations, logs, audit.
-- Toutes les dates sont stockées en ISO 8601 UTC (TEXT) ou en secondes epoch (INTEGER, colonnes *_ts).

CREATE TABLE users (
  id            TEXT PRIMARY KEY,
  display_name  TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
  active        INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

-- Méthodes de connexion rattachées à un compte interne.
--  password     : provider_subject = nom d'utilisateur (minuscules) ; data_enc = hash PBKDF2 + TOTP (chiffré)
--  google       : provider_subject = claim `sub` ; data_enc = tokens + scopes (chiffré)
--  ecoledirecte : provider_subject = id de compte École Directe ; data_enc = jeton de session + élève choisi (chiffré)
CREATE TABLE identities (
  id               TEXT PRIMARY KEY,
  user_id          TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  provider         TEXT NOT NULL CHECK (provider IN ('google', 'ecoledirecte', 'password')),
  provider_subject TEXT NOT NULL,
  -- libellé d'affichage non sensible (nom d'utilisateur, e-mail Google, nom École Directe)
  label            TEXT,
  data_enc         TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  UNIQUE (provider, provider_subject),
  -- une seule identité de chaque type par utilisateur
  UNIQUE (user_id, provider)
);
CREATE INDEX idx_identities_user ON identities (user_id);

-- Sessions : l'identifiant est le SHA-256 du jeton présent dans le cookie.
CREATE TABLE sessions (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  csrf_token    TEXT NOT NULL,
  method        TEXT NOT NULL,
  created_at_ts INTEGER NOT NULL,
  expires_at_ts INTEGER NOT NULL,
  last_seen_ts  INTEGER NOT NULL,
  ip            TEXT,
  user_agent    TEXT
);
CREATE INDEX idx_sessions_user ON sessions (user_id);
CREATE INDEX idx_sessions_expiry ON sessions (expires_at_ts);

-- Compteurs à fenêtre fixe pour le rate limiting.
CREATE TABLE rate_limits (
  key             TEXT NOT NULL,
  window_start_ts INTEGER NOT NULL,
  count           INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (key, window_start_ts)
);

CREATE TABLE invitations (
  id            TEXT PRIMARY KEY,
  token_hash    TEXT NOT NULL UNIQUE,
  -- invite : crée un compte ; reset : réinitialise le mot de passe de target_user_id
  kind          TEXT NOT NULL DEFAULT 'invite' CHECK (kind IN ('invite', 'reset')),
  target_user_id TEXT REFERENCES users (id) ON DELETE CASCADE,
  role          TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
  note          TEXT,
  created_by    TEXT REFERENCES users (id) ON DELETE SET NULL,
  created_at_ts INTEGER NOT NULL,
  expires_at_ts INTEGER NOT NULL,
  used_at_ts    INTEGER,
  used_by       TEXT REFERENCES users (id) ON DELETE SET NULL
);

-- Code d'amorçage du premier admin (haché ; le code en clair n'apparaît que dans les logs du Worker).
CREATE TABLE bootstrap_codes (
  id            TEXT PRIMARY KEY,
  code_hash     TEXT NOT NULL,
  created_at_ts INTEGER NOT NULL,
  expires_at_ts INTEGER NOT NULL,
  used_at_ts    INTEGER,
  attempts      INTEGER NOT NULL DEFAULT 0
);

-- États OAuth (anti-CSRF + PKCE) à usage unique.
CREATE TABLE oauth_states (
  state_hash       TEXT PRIMARY KEY,
  purpose          TEXT NOT NULL CHECK (purpose IN ('login', 'link', 'connect')),
  user_id          TEXT REFERENCES users (id) ON DELETE CASCADE,
  code_verifier_enc TEXT NOT NULL,
  features         TEXT,
  browser_binding  TEXT NOT NULL,
  created_at_ts    INTEGER NOT NULL,
  expires_at_ts    INTEGER NOT NULL
);

-- Étapes intermédiaires de connexion (TOTP, QCM École Directe).
CREATE TABLE login_challenges (
  id            TEXT PRIMARY KEY,
  kind          TEXT NOT NULL CHECK (kind IN ('totp', 'ecoledirecte')),
  purpose       TEXT NOT NULL CHECK (purpose IN ('login', 'link')),
  user_id       TEXT REFERENCES users (id) ON DELETE CASCADE,
  data_enc      TEXT,
  attempts      INTEGER NOT NULL DEFAULT 0,
  created_at_ts INTEGER NOT NULL,
  expires_at_ts INTEGER NOT NULL
);

-- Logs techniques (jamais de secret ni de contenu utilisateur). Purgés au-delà de 90 jours.
CREATE TABLE logs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at  TEXT NOT NULL,
  level       TEXT NOT NULL CHECK (level IN ('info', 'warn', 'error')),
  category    TEXT NOT NULL CHECK (category IN ('auth', 'sync', 'server', 'admin')),
  event       TEXT NOT NULL,
  user_id     TEXT,
  method      TEXT,
  ip          TEXT,
  detail      TEXT
);
CREATE INDEX idx_logs_created ON logs (created_at);
CREATE INDEX idx_logs_category ON logs (category, created_at);

-- Journal d'audit des actions d'administration.
CREATE TABLE audit_log (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at     TEXT NOT NULL,
  actor_id       TEXT,
  action         TEXT NOT NULL,
  target_user_id TEXT,
  detail         TEXT,
  ip             TEXT
);
CREATE INDEX idx_audit_created ON audit_log (created_at);
