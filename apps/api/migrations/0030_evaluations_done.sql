-- Évaluations de l'emploi du temps Pronote cochées « Effectué » : Pronote n'a pas de devoir à cocher, elles restent
-- dans Panel. Rien d'autre n'est enregistré (matière et date viennent de Pronote à chaque lecture).
CREATE TABLE evaluations_done (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- `pronote:{élève}:{idDevoir}`, voir `homeworkRef`
  homework_ref TEXT NOT NULL,
  PRIMARY KEY (user_id, homework_ref)
) WITHOUT ROWID;
