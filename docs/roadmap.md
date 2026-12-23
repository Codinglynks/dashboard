# Roadmap de Panel

Améliorations possibles, établies le 2026-12-22 à partir du code, du README et des fichiers de suivi. Fait depuis :

- notifications push (nouvelles notes, nouveaux devoirs, nouveaux mails, rappel du soir) ;
- objectif de moyenne par matière ;
- créneaux libres qui tiennent compte des cours d'École Directe ou de Pronote, avec ou sans Google Calendar, et suppression
  des cours annulés de Google Agenda ;
- [plan de révision avant un contrôle](#plan-de-révision-avant-un-contrôle), dans Panel et dans Google Agenda, avec École
  Directe et Pronote.

L'effort est une estimation relative : petit, moyen, gros.

Toute amélioration visible suit la règle n°1 d'[`AGENTS.md`](../AGENTS.md) : partir d'un écran d'EDP existant.

## 1. À corriger en premier

| Amélioration              | Constat                                                                                                                                | Effort |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `lint:edp` dans la CI     | Le contrôle de la règle n°1 est dans `pnpm run check`, pas dans `.github/workflows/ci.yml`                                             | petit  |
| Codes de secours TOTP     | Le TOTP est obligatoire pour les admins, sans codes en cas de perte du téléphone                                                       | petit  |
| Test sur de vrais comptes | D'après le README, École Directe et Pronote n'ont été validés que sur des données simulées (README à mettre à jour si c'est déjà fait) | petit  |

## 2. Fonctions les plus utiles au quotidien

| Amélioration                      | Intérêt                                                                                      | Effort |
| --------------------------------- | -------------------------------------------------------------------------------------------- | ------ |
| Découpage des longues tâches      | Répartir 3 h de révisions sur plusieurs créneaux ; une tâche trop longue n'est pas planifiée | moyen  |
| Tâches récurrentes et sous-tâches | « Vocabulaire chaque lundi », étapes d'un exposé                                             | moyen  |
| Recherche Gmail                   | La messagerie École Directe a une recherche, pas la page Gmail                               | petit  |

### Plan de révision avant un contrôle

Modèle EDP : « Simuler une note » (`Grades/GradeSimulation.jsx`), une fenêtre de valeurs proposées, à ajuster puis à valider.

- La répartition (J-7, J-3, J-1, resserrée si le contrôle est proche) est une fonction pure,
  `packages/shared/src/revision-planner.ts` : la fenêtre s'en sert à chaque réglage, sans nouvelle requête, et l'API revérifie
  chaque heure à la validation.
- Les séances sont des tâches (`tasks.plan_id`) : case « Effectué », hors ligne, geste mobile et rappel du soir fonctionnent
  sans code de plus.
- Google Agenda (`apps/api/src/services/revision-calendar.ts`) : Panel enregistre d'abord, puis envoie. L'identifiant de
  l'événement est tiré de celui de la séance, donc renvoyer une séance ne crée jamais de doublon. Un événement absent est
  vérifié un par un avant que la séance disparaisse de Panel. Google Agenda est lu au plus toutes les 5 minutes, sans cron.
- Contrôle déplacé ou annulé (`apps/web/src/panel/revision/exam-changes.ts`) : comparé aux devoirs déjà chargés, sans
  requête de plus. Rien n'est conclu d'une liste vide, enregistrée hors ligne ou d'un autre élève. Pronote change
  l'identifiant d'un devoir avec son énoncé ou sa date : même jour, le plan suit sans rien demander ; autre jour, il
  « semble déplacé ».
- Contrôles Pronote (`apps/api/src/services/pronote-adapter.ts`) : signalés par les évaluations de l'emploi du temps, voir
  [`pronote-progress.md`](pronote-progress.md).
- Objectifs (`apps/api/src/services/revision-objectives.ts`) : l'IA reliée dans les paramètres en propose un par séance,
  seulement quand on appuie sur « Proposer des objectifs ». Elle reçoit la matière, le début de l'énoncé, les durées et les
  jours restants ; elle ne choisit aucun horaire. L'énoncé n'est ni enregistré ni journalisé, et l'objectif validé devient la
  description de la tâche.
- Cours : mêmes lectures que les créneaux libres (`coursesAround`). Un emploi du temps ancien mais complet suffit, avec un
  avertissement ; manquant ou incomplet, aucune séance n'est proposée. Aucune ne l'est pendant un temps de trajet.
- `vendor/edp/` n'est pas modifié par cette fonction.

À savoir : rien n'a encore été vérifié sur de vrais comptes ; seul le calendrier Google principal est lu ; une semaine sans
cours est lue comme libre ; Pronote n'annonce les devoirs que 28 jours à l'avance.

| Étape                                                          | État |
| -------------------------------------------------------------- | ---- |
| 1. Créneaux libres justes : cours retirés, avec ou sans Google | fait |
| 2. Créer et suivre un plan dans Panel                          | fait |
| 3. Séances dans Google Calendar, dans les deux sens            | fait |
| 4. Contrôle déplacé ou annulé : proposer d'adapter le plan     | fait |
| 5. Contrôles signalés par Pronote                              | fait |
| 6. Objectif de chaque séance par l'IA reliée                   | fait |

## 3. Enrichissements

- **Agenda** : plusieurs calendriers Google, au lieu du seul calendrier principal (moyen).
- **Agenda** : export iCal des cours et des devoirs (moyen).
- **Gmail** : envoi de pièces jointes (moyen).
- **Hors ligne** : créer et modifier une tâche sans connexion ; on peut seulement cocher aujourd'hui (moyen).
- **Compte** : exporter ses données et supprimer son compte soi-même ; seul un admin peut supprimer un compte (petit).
- **Recherche globale** : devoirs, tâches, notes et messages au même endroit (gros).

## 4. Plus tard

- **Pronote** : synchronisation par le cron, nécessaire à ses notifications (moyen), puis QR code, double authentification et ENT (gros).
- **Tests de parcours dans la CI** : `apps/web/scripts/e2e-flows.mjs` se lance à la main (moyen).
- **Montée en charge** : le cron traite 3 utilisateurs par passage et par source ; avec beaucoup de
  comptes, les notifications arrivent en retard (moyen).

## Ordre conseillé

1. **Planification** : découpage des longues tâches.
2. **Fiabilité** : `lint:edp` en CI, codes de secours, test sur de vrais comptes.
3. **Le reste**, selon les besoins.

## À décider avant de coder

Aucun modèle EDP n'est encore identifié pour la recherche globale et le plan de révision : le choisir d'abord.
