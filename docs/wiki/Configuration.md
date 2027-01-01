# Configuration

[← Accueil du wiki](Home.md)

Tout se règle sur le Worker **`panel-api`**. `panel-web` n'a aucun secret.

## Secrets

| Nom                       | Obligatoire | Rôle                                                                                                    |
| ------------------------- | ----------- | ------------------------------------------------------------------------------------------------------- |
| `ENCRYPTION_KEY`          | Oui         | Clé AES-256 en base64. Sans elle, l'API répond 503.                                                     |
| `ENCRYPTION_KEY_PREVIOUS` | Non         | Ancienne clé, le temps d'un changement de clé                                                           |
| `GOOGLE_CLIENT_ID`        | Non         | Client OAuth Google                                                                                     |
| `GOOGLE_CLIENT_SECRET`    | Non         | Code secret OAuth Google                                                                                |
| `ED_RELAY_KEY`            | Non         | Clé partagée avec le relais École Directe                                                               |
| `FCM_SERVICE_ACCOUNT`     | Non         | Notifications de l'application Android ([mise en place](../android.md#notifications-de-panel-firebase)) |
| `ED_WIREGUARD_CONF`       | Non         | Contenu d'un `.conf` WireGuard par lequel le relais Netlify joint École Directe                         |
| `TURNSTILE_SECRET_KEY`    | Non         | Clé secrète de Turnstile ([mise en place](#turnstile-et-attestation-de-lapplication))                   |
| `GITHUB_TOKEN`            | Non         | Lecture des releases GitHub, pour les patch notes                                                       |

## Variables

| Nom                     | Défaut | Rôle                                                                                          |
| ----------------------- | ------ | --------------------------------------------------------------------------------------------- |
| `APP_URL`               | vide   | Adresse publique. Vide : celle de la requête.                                                 |
| `ALLOWED_ORIGINS`       | vide   | Origines supplémentaires acceptées (contrôle CSRF)                                            |
| `ED_API_BASE`           | —      | Adresse du relais, terminée par `/v3`. Vide : École Directe désactivé.                        |
| `ED_PROTOCOL`           | `web`  | Protocole École Directe : `web` ou `mobile`                                                   |
| `DISABLE_GMAIL`         | vide   | `true` coupe Gmail, sans toucher à Calendar ni à la connexion Google                          |
| `DISABLE_PRONOTE`       | vide   | `true` coupe Pronote                                                                          |
| `PRONOTE_ALLOWED_HOSTS` | vide   | Domaines Pronote acceptés en plus d'`index-education.net`, séparés par des virgules           |
| `ADMIN_CONTACT_EMAIL`   | vide   | Contact affiché dans la politique de confidentialité                                          |
| `GITHUB_REPO`           | —      | Dépôt dont les releases sont annoncées (`propriétaire/dépôt`)                                 |
| `TURNSTILE_SITE_KEY`    | vide   | Clé publique de Turnstile. Vide : connexions non vérifiées, sur le site et dans l'application |
| `SYNC_BATCH_SIZE`       | `3`    | Utilisateurs synchronisés par passage (20 au plus)                                            |
| `LOG_RETENTION_DAYS`    | `90`   | Conservation des journaux, en jours                                                           |

**Où les définir ?** Une variable écrite dans `apps/api/wrangler.toml` écrase celle du tableau de bord Cloudflare à chaque
déploiement. Une variable absente du fichier est conservée, grâce à `keep_vars = true`. Un secret ne doit jamais être écrit
dans le dépôt.

En local, les valeurs vont dans `apps/api/.dev.vars`, à copier depuis `.dev.vars.example`.

## Turnstile et attestation de l'application

Une fois activée, la connexion et la création de compte n'acceptent que le site (Turnstile) et l'application Android publiée
(attestation matérielle). Les **deux** clés activent les deux contrôles ensemble ; en retirer une les coupe aussitôt.

À faire **dans cet ordre**, sinon les applications déjà installées ne peuvent plus se connecter :

1. Publier une release Android qui contient l'attestation, puis l'exiger dans Admin › « Application Android » (version
   nécessaire) : les téléphones se mettent à jour.
2. Cloudflare › Turnstile › Ajouter un widget : domaine du site, mode **Invisible** (un autre mode afficherait un cadre
   étranger à l'interface).
3. Sur le Worker `panel-api` : variable `TURNSTILE_SITE_KEY` et secret `TURNSTILE_SECRET_KEY`.

Ensuite, un APK d'essai ne peut plus se connecter à la production : sa clé de signature est publique.

Un refus figure dans les journaux (`client_check_failed`, avec sa raison). `client_check_unavailable` signale une panne de
Cloudflare ou de Google, ou un secret faux : les connexions passent alors sans ce contrôle.

## Versions et patch notes

Une **release GitHub** publiée est une nouvelle version : chaque utilisateur voit une fois, à l'ouverture de Panel, une
fenêtre avec les notes de la release et ses commits depuis la release précédente. Elle se rouvre par **Patch Notes** dans le
menu du compte (« Plus » sur mobile), et le numéro de version s'affiche sous le logo.

Un déploiement **sans release** est un hotfix : la page se recharge avec le nouveau code, sans rien annoncer. Les brouillons
et les préversions sont ignorés. Un compte créé après la release ne la voit pas s'ouvrir.

Dans l'[application Android](../android.md), un déploiement du site ne change rien, et les notes attendent la mise à jour de l'APK.

Le navigateur ne contacte jamais GitHub : `panel-api` lit les releases, les garde 10 minutes en base et les expose sur
`GET /api/app/release`. Le dépôt étant privé, il lui faut un jeton :

1. GitHub → Settings → Developer settings → Fine-grained tokens : accès au seul dépôt de Panel, permission
   **Contents : Read-only**.
2. `cd apps/api && pnpm exec wrangler secret put GITHUB_TOKEN`, ou dans le tableau de bord Cloudflare (`panel-api` →
   Settings → Variables and Secrets).

Sans jeton, rien ne s'affiche. Un jeton expiré ou refusé laisse la dernière version connue et écrit
`release_check_failed` dans Admin → Journaux. Titres des commits et notes sont visibles de tous les utilisateurs connectés.

## Changer la clé de chiffrement

1. Définir le secret `ENCRYPTION_KEY_PREVIOUS` avec la clé actuelle.
2. Définir `ENCRYPTION_KEY` avec une nouvelle clé (`openssl rand -base64 32`).
3. Attendre que le nettoyage quotidien ait tout rechiffré (200 lignes par table et par jour) : dans Admin → Journaux,
   l'entrée `cleanup_done` indique `done: 0`. `unreadable` compte les valeurs qu'aucune des deux clés ne peut lire.
4. Supprimer `ENCRYPTION_KEY_PREVIOUS`.

Dans l'autre ordre, les données sont illisibles jusqu'à ce que l'ancienne clé soit définie. Les caches et les connexions en
cours ne sont pas rechiffrés : ils expirent d'eux-mêmes, en 7 jours au plus.

## Tâches planifiées

Horaires en UTC, dans `apps/api/wrangler.toml`. Ils doivent rester identiques aux constantes de
`apps/api/src/services/cron-sync.ts`.

| Horaire              | Fréquence             | Rôle                                                                    |
| -------------------- | --------------------- | ----------------------------------------------------------------------- |
| `*/15 * * * *`       | Toutes les 15 minutes | Synchronisation Gmail                                                   |
| `5,20,35,50 * * * *` | Toutes les 15 minutes | Rappel du soir en notification, sinon analyse des mails par l'IA reliée |
| `7,37 * * * *`       | Deux fois par heure   | Synchronisation École Directe                                           |
| `30 3 * * *`         | Chaque nuit           | Purge des journaux, sessions, invitations, caches et annonces expirés   |

Chaque passage traite `SYNC_BATCH_SIZE` utilisateurs, en commençant par les moins récemment synchronisés. Avec beaucoup de
comptes, un utilisateur donné n'est donc pas mis à jour à chaque passage. Pronote n'a pas de synchronisation planifiée.
Les notifications des nouvelles notes, des nouveaux devoirs et des nouveaux mails partent à la fin de ces synchronisations ; elles ne demandent
aucune variable.

## Vérifier l'état

`GET /api/health` indique si la clé de chiffrement, Google et Gmail sont configurés, sans jamais afficher de valeur.
