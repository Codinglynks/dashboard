# API

[← Accueil du wiki](Home.md)

API interne, réservée au frontend de Panel : pas de clé d'API, pas de garantie de stabilité.

## Règles communes

- **Authentification** : cookie de session.
- **Modifications** : en-tête `X-CSRF-Token`, obtenu par `GET /api/auth/csrf`, et `Origin` valide.
- **Dates** : ISO 8601.
- **Erreurs** : `{ "error": { "code": "…", "message": "…" } }`.

| Statut | Code                             | Signification                                                                    |
| ------ | -------------------------------- | -------------------------------------------------------------------------------- |
| 400    | `validation_error`               | Données refusées par le schéma                                                   |
| 403    | `privacy_not_accepted`           | Politique de confidentialité à accepter                                          |
| 403    | `totp_setup_required`            | Administrateur sans double authentification                                      |
| 403    | `client_check_failed`            | Connexion sans preuve Turnstile (site) ou attestation (application) valable      |
| 409    | `reauth_required`                | Session de l'établissement expirée                                               |
| 403    | `password_confirmation_required` | Confirmer le mot de passe (`POST /api/account/reauth`), puis renvoyer la requête |
| 403    | `recent_login_required`          | Se reconnecter (compte sans mot de passe)                                        |
| 413    | `body_too_large`                 | Requête de plus de 1 Mo                                                          |
| 429    | `rate_limited`                   | Trop de requêtes ou de tentatives ; voir `Retry-After`                           |
| 503    | `misconfigured`                  | `ENCRYPTION_KEY` manquante                                                       |

## Routes

### Session et compte

| Route                                                   | Rôle                                                       |
| ------------------------------------------------------- | ---------------------------------------------------------- |
| `GET /api/health`                                       | État de la configuration                                   |
| `GET /api/auth/config`, `/csrf`, `/session`             | Fonctions disponibles, jeton CSRF, session                 |
| `POST /api/auth/login`, `/login/totp`, `/logout`        | Connexion par mot de passe, code, déconnexion              |
| `GET`, `POST /api/auth/bootstrap`                       | Premier administrateur                                     |
| `POST /api/auth/app-challenge`                          | Défi à attester avant une connexion depuis l'application   |
| `GET /api/auth/invitation/:token`                       | Lire une invitation                                        |
| `POST /api/auth/register`, `/reset-password`            | Créer un compte, changer de mot de passe par lien          |
| `POST /api/auth/ecoledirecte/login`, `/mfa`             | Connexion École Directe et QCM                             |
| `POST /api/auth/ecoledirecte/register`, `/register/mfa` | Création de compte avec École Directe                      |
| `GET /api/auth/google/login`, `/callback`               | Connexion Google par redirection                           |
| `POST /api/auth/web-handoff`, `/open`                   | Ouvrir le site depuis l'application Android, déjà connecté |
| `POST /api/auth/google/fedcm/start`, `/fedcm`           | Connexion Google sans quitter la page                      |
| `GET /api/account`                                      | Informations du compte                                     |
| `PATCH /api/account/profile`, `/preferences`            | Nom affiché, page d'accueil                                |
| `GET`, `PUT`, `DELETE /api/account/avatar`              | Photo de profil                                            |
| `POST /api/account/password`                            | Créer ou changer le mot de passe                           |
| `POST /api/account/reauth`                              | Confirmer le mot de passe avant une action sensible        |
| `POST /api/account/totp/setup`, `/enable`, `/disable`   | Double authentification                                    |
| `PATCH /api/account/totp/login`                         | Demander ou non le code à la connexion (admin)             |
| `GET`, `POST /api/account/trusted-devices`              | Lister, ajouter un appareil de confiance (admin)           |
| `POST …/trusted-devices/options`, `DELETE …/:id`        | Préparer l'ajout (code TOTP), retirer un appareil          |
| `POST /api/account/sessions/revoke-others`              | Déconnecter les autres appareils                           |
| `DELETE /api/account/identities/:id`                    | Détacher une méthode de connexion                          |
| `POST /api/account/privacy/accept`                      | Accepter la politique de confidentialité                   |
| `GET`, `PATCH /api/onboarding`                          | Assistant de première connexion                            |

### Tâches et agenda

| Route                                           | Rôle                                                                                       |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `GET`, `POST /api/tasks`                        | Lister (`?status=open`, `todo`, `in_progress`, `done`), avec les plans de révision ; créer |
| `GET`, `PATCH`, `DELETE /api/tasks/:id`         | Lire, modifier, supprimer                                                                  |
| `GET /api/calendar/events`, `/free-slots`       | Événements, créneaux libres (31 jours au plus)                                             |
| `GET /api/calendar/suggestions?days=7`          | Proposer des créneaux (1 à 21 jours)                                                       |
| `POST /api/calendar/schedule`                   | Planifier une tâche (12 heures au plus)                                                    |
| `DELETE /api/calendar/schedule/:taskId`         | Retirer une tâche de l'agenda                                                              |
| `GET /api/calendar/cancelled-courses`           | Cours annulés encore dans Google Agenda (`?from=&to=`)                                     |
| `POST /api/calendar/cancelled-courses/remove`   | Les supprimer de Google Agenda (20 au plus)                                                |
| `PATCH /api/calendar/events/:eventId`           | Déplacer un événement                                                                      |
| `GET /api/revision/availability`                | Temps libre et occupé avant un contrôle (`?examDate=`)                                     |
| `POST /api/revision/objectives`                 | Objectif de chaque séance, proposé par l'IA reliée (rien n'est enregistré)                 |
| `POST /api/revision/plans`                      | Créer un plan de révision (renvoie l'existant s'il y en a un)                              |
| `PUT`, `DELETE /api/revision/plans/:id`         | Remplacer les séances à faire ; supprimer le plan                                          |
| `PATCH /api/revision/plans/:id`                 | Garder le plan tel quel malgré un contrôle déplacé ou annulé                               |
| `PATCH /api/revision/sessions/:id`              | Déplacer une séance                                                                        |
| `POST /api/revision/plans/:id/sync`             | Ajouter le plan à Google Agenda, ou envoyer ce qui manque                                  |
| `POST /api/revision/sync`                       | Envoyer ce qui attend, reprendre les changements de Google                                 |
| `GET`, `PUT /api/settings`                      | Règles de temps libre                                                                      |
| `GET /api/dashboard/today`, `/week`             | Données de l'Accueil et de l'Agenda                                                        |
| `GET /api/dashboard/today/slots`, `/week/slots` | Leurs créneaux libres, et `coursesIssue` si les cours manquent                             |
| `GET /api/dashboard/week/travel`                | Temps de trajet de la semaine                                                              |

### Données scolaires

Préfixe `/api/ecoledirecte`. Pronote reprend les mêmes chemins sous `/api/pronote`, sauf mention contraire.

| Route                                                                 | Rôle                                                                  |
| --------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `GET /status`, `POST /link`                                           | État, rattachement                                                    |
| `POST /link/mfa`, `/sync`, `DELETE /password`                         | QCM, synchronisation, oubli du mot de passe (École Directe seulement) |
| `DELETE /`                                                            | Détacher (Pronote seulement)                                          |
| `PUT /student`                                                        | Choisir l'élève                                                       |
| `GET /notes`, `/grades`, `/timeline`                                  | Notes, dernières notes, fil d'actualité                               |
| `GET`, `PUT`, `DELETE /goals/:studentId`                              | Objectifs de moyenne d'un élève, par matière et par période           |
| `GET /homework`, `/homework/:date`                                    | Devoirs à venir, détail d'un jour                                     |
| `PUT /homework/done`                                                  | Cocher ou décocher des devoirs                                        |
| `POST /homework/:id/task`                                             | Tâche servant à planifier un devoir                                   |
| `GET /timetable/courses`                                              | Emploi du temps                                                       |
| `GET /schoollife`, `/documents`                                       | Vie scolaire, documents                                               |
| `GET /messages`, `/messages/:id`                                      | Messagerie                                                            |
| `POST /messages/unread`, `/archive`, `/unarchive`, `/delete`, `/move` | Organiser les messages (École Directe seulement)                      |
| `GET /messages/recipients`, `POST /messages/send`                     | Destinataires possibles, envoyer un message (École Directe seulement) |
| `POST /folders`, `PATCH`, `DELETE /folders/:id`                       | Dossiers (École Directe seulement)                                    |
| `GET /files/:type/:id`                                                | Télécharger un fichier                                                |

Pour Pronote, `/timeline`, `/grades` et `/documents` renvoient des listes vides.

### Google

| Route                                             | Rôle                                     |
| ------------------------------------------------- | ---------------------------------------- |
| `GET /api/google/status`                          | Fonctions autorisées                     |
| `POST /api/google/connect`, `/revoke`             | Autoriser une fonction, révoquer l'accès |
| `GET /api/gmail/threads`, `/threads/:id`          | Conversations                            |
| `POST /api/gmail/threads/:id/modify`              | Archiver, déplacer, corbeille, marquer   |
| `POST /api/gmail/threads/:id/reply`               | « Pas de réponse à donner », ou annuler  |
| `POST /api/gmail/replies/analyze`                 | Analyser les mails avec l'IA reliée      |
| `POST /api/gmail/replies/keyless`                 | IA sans clé : requêtes de quatre mails   |
| `POST /api/gmail/replies/keyless/answers`         | IA sans clé : enregistrer leurs avis     |
| `GET /api/gmail/messages/:id/attachments/:partId` | Pièce jointe                             |
| `GET /api/gmail/image`                            | Image distante d'un mail                 |
| `POST /api/gmail/messages/:id/task`               | Créer une tâche depuis un mail           |
| `POST /api/gmail/sync`, `/send`                   | Synchroniser, envoyer                    |
| `GET`, `PUT`, `PATCH`, `DELETE /api/ai`           | IA reliée (la clé n'est jamais renvoyée) |
| `GET /api/ai/models`                              | Modèles accessibles avec la clé          |

### Notifications

| Route                                  | Rôle                                                |
| -------------------------------------- | --------------------------------------------------- |
| `GET /api/push`                        | Clé publique VAPID et alertes choisies              |
| `PATCH /api/push/settings`             | Choisir les alertes                                 |
| `PUT`, `DELETE /api/push/subscription` | Abonner ou désabonner l'appareil (session en cours) |
| `POST /api/push/test`                  | Envoyer une notification d'essai à l'appareil       |

### Annonces et administration

| Route                                                           | Rôle                                               |
| --------------------------------------------------------------- | -------------------------------------------------- |
| `GET /api/announcements`, `POST /api/announcements/:id/read`    | Annonces à lire, marquer comme lue                 |
| `GET /api/app/refresh`                                          | Version de l'ordre de rechargement                 |
| `GET /api/app/android/minimum`                                  | Version Android nécessaire (sans session)          |
| `GET /api/app/android/:canal`, `…/<versionCode>.apk`            | Mises à jour Android (sans session)                |
| `GET /api/app/release`, `POST /api/app/release/seen`            | Dernière release et ses commits, marquer comme vue |
| `POST /api/admin/unlock`                                        | Déverrouiller pour 15 minutes                      |
| `POST /api/admin/unlock/device/options`, `/unlock/device`       | Déverrouiller avec un appareil de confiance        |
| `POST /api/admin/lock`                                          | Reverrouiller en quittant l'administration         |
| `GET`, `POST /api/admin/invitations`, `DELETE …/:id`            | Invitations                                        |
| `GET /api/admin/users`, `DELETE …/:id`                          | Comptes                                            |
| `PATCH /api/admin/users/:id/role`                               | Rôle                                               |
| `POST /api/admin/users/:id/deactivate`, `/reactivate`           | Accès                                              |
| `POST /api/admin/users/:id/reset-password`                      | Lien de mot de passe                               |
| `POST /api/admin/users/:id/onboarding/reset`, `/privacy/reset`  | Relancer l'assistant, l'acceptation                |
| `DELETE /api/admin/users/:id/identities/:identityId`            | Délier une méthode de connexion                    |
| `POST /api/admin/privacy/reset`                                 | Redemander l'acceptation à tous                    |
| `GET /api/admin/logs`, `/audit`, `/sync-status`                 | Journaux et synchronisations                       |
| `GET`, `POST /api/admin/announcements`, `PATCH`, `DELETE …/:id` | Gérer les annonces                                 |
| `POST /api/admin/refresh`                                       | Recharger tous les appareils                       |
| `GET`, `PUT /api/admin/android-minimum`                         | Version Android nécessaire                         |

Toute route `/api/admin/*` est verrouillée par défaut, sauf le déverrouillage et les invitations.
