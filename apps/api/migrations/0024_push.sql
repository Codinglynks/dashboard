-- Notifications push. Un abonnement par navigateur, lié à la session qui l'a créé : se déconnecter ou fermer les
-- autres sessions l'efface (lib/sessions.ts). Une session simplement expirée ne coupe pas les notifications.
CREATE TABLE push_subscriptions (
  -- SHA-256 de l'adresse d'envoi
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  -- JSON chiffré : adresse d'envoi et clés du navigateur
  data_enc   TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_push_subscriptions_user ON push_subscriptions (user_id);

-- Alertes choisies, pour tous les appareils du compte.
CREATE TABLE push_settings (
  user_id       TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  grades        INTEGER NOT NULL DEFAULT 1 CHECK (grades IN (0, 1)),
  mails         INTEGER NOT NULL DEFAULT 1 CHECK (mails IN (0, 1)),
  reminder      INTEGER NOT NULL DEFAULT 1 CHECK (reminder IN (0, 1)),
  -- Date (secondes) du dernier mail pris en compte : les plus anciens ne sont jamais annoncés
  mails_since   INTEGER NOT NULL,
  -- Jour (AAAA-MM-JJ, heure locale) du dernier rappel du soir
  reminder_date TEXT
);
