# Base de données

[← Accueil du wiki](Home.md)

Base **Cloudflare D1** (SQLite), nommée `panel-db`. Les colonnes en `_enc` sont chiffrées avec `ENCRYPTION_KEY`. Les colonnes
en `_ts` sont en secondes ; les autres dates sont en ISO 8601 UTC, sauf quelques horodatages de cache en millisecondes.

## Tables

| Table                       | Contenu                                                                                             |
| --------------------------- | --------------------------------------------------------------------------------------------------- |
| `users`                     | Comptes : nom, rôle, état, assistant, page d'accueil, confidentialité                               |
| `identities`                | Méthodes de connexion : mot de passe, Google, École Directe                                         |
| `sessions`                  | Sessions ouvertes, confirmation du mot de passe, déverrouillage de l'administration                 |
| `invitations`               | Invitations et liens de mot de passe                                                                |
| `bootstrap_codes`           | Code du premier administrateur                                                                      |
| `oauth_states`              | Connexions Google en cours                                                                          |
| `login_challenges`          | Étapes intermédiaires : code TOTP, QCM                                                              |
| `trusted_devices`           | Appareils de confiance des administrateurs : nom, clé publique, compteur, dates                     |
| `trusted_device_challenges` | Demandes d'ajout ou d'ouverture en cours, à usage unique                                            |
| `app_challenges`            | Défis attestés par l'application Android à la connexion, à usage unique, valables 2 minutes         |
| `rate_limits`               | Compteurs de tentatives                                                                             |
| `user_settings`             | Règles de temps libre                                                                               |
| `user_avatars`              | Photos de profil                                                                                    |
| `tasks`                     | Tâches, devoir lié et créneau planifié ; séances de révision (`plan_id`, `calendar_state`)          |
| `revision_plans`            | Plans de révision : un par contrôle, supprimé avec sa dernière séance                               |
| `ed_grades`                 | Dernières notes École Directe, chiffrées                                                            |
| `grade_goals`               | Objectifs de moyenne par élève, matière et période, chiffrés                                        |
| `ed_cache`                  | Réponses École Directe et Pronote, chiffrées                                                        |
| `pronote_accounts`          | Compte Pronote : jeton et session chiffrés, verrou                                                  |
| `evaluations_done`          | Évaluations Pronote sans devoir cochées « Effectué », supprimées au détachement                     |
| `gmail_messages`            | En-têtes de mails                                                                                   |
| `gmail_replies`             | Mails à répondre : avis de l'IA, mails retirés par l'utilisateur                                    |
| `ai_settings`               | IA reliée : fournisseur, modèle, clé API chiffrée, état                                             |
| `gmail_labels`              | Libellés Gmail                                                                                      |
| `sync_state`                | Dernière synchronisation, par utilisateur et par source ; devoirs déjà connus                       |
| `web_handoffs`              | Jetons d'une minute qui ouvrent le site depuis l'application Android, déjà connecté                 |
| `push_subscriptions`        | Appareils abonnés aux notifications, adresse d'envoi ou identifiant Firebase chiffré                |
| `push_settings`             | Alertes choisies, derniers mails et rappel annoncés                                                 |
| `announcements`             | Annonces                                                                                            |
| `announcement_reads`        | Lectures des annonces                                                                               |
| `app_state`                 | État global : ordre de rechargement, clés VAPID et jeton Firebase chiffrés, dernière release GitHub |
| `logs`, `audit_log`         | Journal technique, journal d'audit                                                                  |

Une tâche a une origine (`source`) : `manual`, `gmail` ou `ecoledirecte`. Cette dernière est créée seulement quand on
planifie un devoir, École Directe ou Pronote, et reste masquée dans le Cahier de texte.

## Migrations

Elles sont dans `apps/api/migrations`, numérotées et appliquées dans l'ordre.

```bash
pnpm --filter @panel/api run db:migrate:local     # base locale
pnpm --filter @panel/api run db:migrate:remote    # production (déjà fait par le déploiement)
```

Pour changer la base :

1. Créer un fichier avec le numéro suivant. **Ne jamais modifier une migration déjà appliquée.**
2. Commenter en français ce qui change et l'effet sur les données existantes.
3. Donner un `user_id` à toute table métier, avec suppression en cascade.
4. Pour une migration qui supprime ou transforme des données, ajouter un test dans `apps/api/test/migrations.test.ts`.
