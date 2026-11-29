-- Compétences des évaluations de compétence (valeur vide, niveaux 1 à 4 ou non évaluée).
-- JSON : [{ "id", "name", "level" }], NULL pour les notes ordinaires.
ALTER TABLE ed_grades ADD COLUMN skills TEXT;
