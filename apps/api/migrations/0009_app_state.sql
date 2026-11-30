-- État global de l'application (clé / valeur). `refresh_token` : changé par un admin pour demander à tous
-- les clients ouverts de se recharger.
CREATE TABLE app_state (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
