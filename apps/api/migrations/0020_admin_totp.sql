-- Panel Admin : un code TOTP le déverrouille pour une durée limitée, propre à la session (perdu avec elle).
ALTER TABLE sessions ADD COLUMN admin_unlocked_until_ts INTEGER;
