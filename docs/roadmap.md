# Roadmap de Panel

Améliorations possibles, établies le 2026-12-22 à partir du code, du README et des fichiers de suivi. Rien n'est
commencé. L'effort est une estimation relative : petit, moyen, gros.

Toute amélioration visible suit la règle n°1 d'[`AGENTS.md`](../AGENTS.md) : partir d'un écran d'EDP existant.

## 1. À corriger en premier

| Amélioration                                  | Constat                                                                                                                                                 | Effort |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Créneaux libres qui tiennent compte des cours | Le calcul ne regarde que Google Calendar et les réglages personnels (`apps/api/src/services/agenda.ts`) : une tâche peut être proposée pendant un cours | moyen  |
| Créneaux libres sans Google                   | Sans Google Calendar, aucun créneau n'est calculé, alors que l'emploi du temps pourrait suffire                                                         | moyen  |
| `lint:edp` dans la CI                         | Le contrôle de la règle n°1 est dans `pnpm run check`, pas dans `.github/workflows/ci.yml`                                                              | petit  |
| Codes de secours TOTP                         | Le TOTP est obligatoire pour les admins, sans codes en cas de perte du téléphone                                                                        | petit  |
| Test sur de vrais comptes                     | D'après le README, École Directe et Pronote n'ont été validés que sur des données simulées (README à mettre à jour si c'est déjà fait)                  | petit  |

## 2. Fonctions les plus utiles au quotidien

| Amélioration                       | Intérêt                                                                                      | Effort |
| ---------------------------------- | -------------------------------------------------------------------------------------------- | ------ |
| Notifications push                 | Nouvelle note, contrôle demain, tâche en retard (sur iPhone, l'app doit être installée)      | gros   |
| Découpage des longues tâches       | Répartir 3 h de révisions sur plusieurs créneaux ; une tâche trop longue n'est pas planifiée | moyen  |
| Plan de révision avant un contrôle | Proposer des séances à J-7, J-3 et J-1                                                       | moyen  |
| Tâches récurrentes et sous-tâches  | « Vocabulaire chaque lundi », étapes d'un exposé                                             | moyen  |
| Recherche Gmail                    | La messagerie École Directe a une recherche, pas la page Gmail                               | petit  |

## 3. Enrichissements

- **Notes** : objectif par matière, avec la note nécessaire au prochain contrôle, en complément de la simulation (moyen).
- **Agenda** : plusieurs calendriers Google, au lieu du seul calendrier principal (moyen).
- **Agenda** : export iCal des cours et des devoirs (moyen).
- **Gmail** : envoi de pièces jointes (moyen).
- **Hors ligne** : créer et modifier une tâche sans connexion ; on peut seulement cocher aujourd'hui (moyen).
- **Compte** : exporter ses données et supprimer son compte soi-même ; seul un admin peut supprimer un compte (petit).
- **Recherche globale** : devoirs, tâches, notes et messages au même endroit (gros).

## 4. Plus tard

- **Pronote** : synchronisation par le cron (moyen), puis QR code, double authentification et ENT (gros).
- **Tests de parcours dans la CI** : `apps/web/scripts/e2e-flows.mjs` se lance à la main (moyen).
- **Montée en charge** : le cron traite 3 utilisateurs par passage et par source ; à revoir avant les notifications s'il
  y a beaucoup de comptes (moyen).

## Ordre conseillé

1. **Fiabilité** : cours dans les créneaux libres, `lint:edp` en CI, codes de secours.
2. **Planification** : découpage des tâches, puis plan de révision ; les deux dépendent de créneaux justes.
3. **Notifications** : d'abord les nouvelles notes, que le cron enregistre déjà. Elles n'arrivent que si la session
   École Directe est valide ou le mot de passe enregistré.
4. **Le reste**, selon les besoins.

## À décider avant de coder

Aucun modèle EDP n'est encore identifié pour la recherche globale et le plan de révision : le choisir d'abord.
