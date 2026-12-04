-- Dernière requête authentifiée du compte, affichée dans l'administration. `sessions.last_seen_ts` disparaît
-- avec la session (déconnexion, expiration) : on garde donc la valeur sur le compte.
ALTER TABLE users ADD COLUMN last_seen_at TEXT;

UPDATE users SET last_seen_at = (
  SELECT strftime('%Y-%m-%dT%H:%M:%fZ', MAX(s.last_seen_ts), 'unixepoch')
    FROM sessions s WHERE s.user_id = users.id
);
