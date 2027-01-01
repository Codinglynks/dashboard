-- Défis à usage unique que la puce du téléphone atteste avant une connexion depuis l'application Android
-- (services/official-client.ts).
CREATE TABLE app_challenges (
  challenge_hash TEXT PRIMARY KEY,
  expires_at_ts  INTEGER NOT NULL
);
