-- Temps de trajet prévu quand un événement de Google Agenda a lieu ailleurs (0 : aucun trajet).
ALTER TABLE user_settings ADD COLUMN travel_minutes INTEGER NOT NULL DEFAULT 30;
