-- Passage de l'application Android au navigateur, sans se reconnecter (rattachement de Google) : jeton à usage unique,
-- valable une minute, lié à la session de l'application (services/web-handoff.ts).
CREATE TABLE web_handoffs (
  token_hash    TEXT PRIMARY KEY,
  session_id    TEXT NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
  expires_at_ts INTEGER NOT NULL
);
