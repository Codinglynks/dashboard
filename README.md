[![CI](https://github.com/Codinglynks/dashboard/actions/workflows/ci.yml/badge.svg)](https://github.com/Codinglynks/dashboard/actions/workflows/ci.yml) [![Android](https://github.com/Codinglynks/dashboard/actions/workflows/android.yml/badge.svg)](https://github.com/Codinglynks/dashboard/actions/workflows/android.yml)

# Panel — tableau de bord perso (tâches, Google Calendar, Gmail, École Directe)

Panel regroupe au même endroit : vos **tâches** (manuelles ou créées depuis un mail, affichées dans le cahier de texte),
votre **agenda Google**, vos **mails Gmail** et vos **devoirs / notes École Directe**, avec le calcul de vos
**créneaux libres** et la proposition de planification des tâches. Multi-utilisateur, sur invitation uniquement.

> [!IMPORTANT]
> **AGENTS IA ET CONTRIBUTEURS : LIRE [`AGENTS.md`](AGENTS.md) AVANT TOUTE MODIFICATION. SON RESPECT EST
> OBLIGATOIRE.**
>
> - **L'interface doit être 100 % native Ecole Directe Plus** : mêmes composants, variables, animations et ton ;
>   rien ne doit paraître « ajouté ». C'est la priorité n°1 du projet.
> - **La version mobile doit être fonctionnelle** : tout doit être utilisable au doigt sur téléphone, pas seulement
>   s'afficher.
> - **`apps/web/src/vendor/edp/` ne se modifie pas**, sauf dernier recours documenté dans son `NOTICE.md`.
>
> Pour comprendre la structure : § [Structure](#structure) et § [8](#8-frontend--linterface-decole-directe-plus)
> ci-dessous, [`docs/edp-refonte.md`](docs/edp-refonte.md), [`docs/mobile-progress.md`](docs/mobile-progress.md),
> [`apps/web/src/vendor/edp/NOTICE.md`](apps/web/src/vendor/edp/NOTICE.md).

**Documentation** : le [wiki](docs/wiki/Home.md) (utilisation, administration, développement). Il se publie dans le wiki
GitHub avec `bash scripts/publish-wiki.sh`.

- **Backend** : TypeScript, [Hono](https://hono.dev) sur Cloudflare Workers, base **D1**, Cron Triggers.
- **Frontend** : React + Vite (TypeScript), servi comme **Worker avec assets statiques**.
- **Validation** : zod, schémas partagés (`packages/shared`). **Crypto** : WebCrypto uniquement.
- **Tests** : Vitest + `@cloudflare/vitest-pool-workers` (Google, Gmail, Calendar et École Directe sont mockés).

```
Navigateur ──► panel.tondomaine.fr ──► Worker « panel-web »
                                        ├─ /api/*  ──(Service Binding API)──► Worker « panel-api » ──► D1 (DB)
                                        └─ le reste ─► assets statiques (SPA React)
                                      Cron Triggers ──────────────────────► Worker « panel-api » (synchros, purge)
```

Le front et l'API partagent **la même origine** : le frontend n'appelle que des chemins relatifs `/api/...`
(aucun CORS, cookies de session first-party). Le Worker `panel-api` n'est **pas** exposé publiquement
(`workers_dev = false`) : il n'est joignable que par la Service Binding du Worker `panel-web`.

## Structure

```
apps/api/        Worker Hono (projet Cloudflare n°1, racine = apps/api)
  src/routes/        auth, account, google, ecoledirecte, tasks, calendar, gmail, dashboard, admin, announcements
  src/services/      logique métier (créneaux libres, planification, synchros, bootstrap…)
  src/integrations/  clients Google/Gmail/Calendar et École Directe (isolés, mockables)
  src/lib/           crypto, sessions, CSRF, rate limiting, logs, TOTP
  src/db/            accès D1            migrations/   migrations SQL versionnées
apps/web/        Frontend (projet Cloudflare n°2, racine = apps/web) + worker/index.ts (relais /api/*)
  src/vendor/edp/    interface d'Ecole Directe Plus (MIT, voir LICENSE.md et NOTICE.md)
  src/edp/           couche de données (data.ts), adaptateurs et contexte qui font tourner l'interface d'EDP
  src/panel/         pages et composants propres au panel (connexion, tâches, agenda, Gmail, réglages, admin)
  scripts/           API factice pour le développement (mock-api.mjs)
apps/android/    application Android native (Kotlin, Compose, Material 3) et sa publication (docs/android.md)
packages/shared/ schémas zod et types partagés (consommé en TypeScript source, sans étape de build)
deploy/ed-proxy/ relais École Directe hors Cloudflare : VPS Ubuntu (server.mjs, install.sh, systemd, Caddy) ou Netlify
```

## Prérequis

Node ≥ 20 (22 recommandé), [pnpm](https://pnpm.io) 10 (`corepack enable`), un compte Cloudflare, un compte Google.

```bash
pnpm install
pnpm run check   # format + lint + typecheck + tests
```

---

## 1. Projet Google Cloud (Calendar + Gmail + connexion Google) — _optionnel_

> **L'intégration Google est facultative.** Si `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` sont omis (ou vides), elle est
> simplement **ignorée** : pas de bouton « Se connecter avec Google », Calendar/Gmail désactivés, cron Gmail inactif, et
> tout le reste (tâches, École Directe, login par mot de passe, admin) fonctionne normalement. Sautez ce §1 si vous n'en
> voulez pas.

1. <https://console.cloud.google.com> → créez un projet (ex. « Panel »).
2. **API et services → Bibliothèque** : activez **Google Calendar API** et **Gmail API**.
3. **API et services → Écran de consentement OAuth** (« Google Auth Platform ») :
   - Type d'utilisateur : **Externe**. Renseignez nom de l'app, e-mail d'assistance et e-mail développeur.
   - **Champs d'application** : ajoutez `openid`, `email`, `profile`,
     `https://www.googleapis.com/auth/calendar.events`, `https://www.googleapis.com/auth/calendar.readonly`,
     `https://www.googleapis.com/auth/gmail.readonly`, `https://www.googleapis.com/auth/gmail.send` et
     `https://www.googleapis.com/auth/gmail.modify` (archiver, changer de libellé, mettre à la corbeille, marquer lu / non lu).
   - **État de publication : passez l'application en « En production »** (bouton _Publier l'application_).
     ⚠️ En mode « Test », Google **expire les refresh tokens au bout de 7 jours** : Calendar/Gmail se déconnecteraient
     chaque semaine. Les scopes Gmail étant « restreints », l'écran affichera « application non validée » : pour un usage
     personnel/familial (moins de 100 utilisateurs) cliquez _Paramètres avancés → Accéder à Panel_ ; aucune vérification
     Google n'est requise tant que vous ne dépassez pas ce plafond.
4. **Identifiants → Créer des identifiants → ID client OAuth** :
   - Type d'application : **Application Web**.
   - **URI de redirection autorisés** (un par environnement, exactement) :
     - production : `https://panel.tondomaine.fr/api/auth/google/callback`
     - local (Vite) : `http://localhost:5173/api/auth/google/callback`
     - local (Worker web) : `http://localhost:8788/api/auth/google/callback`
   - **Origines JavaScript autorisées** : l'origine de chaque environnement ci-dessus (`https://panel.tondomaine.fr`,
     `http://localhost:5173`…). Sans elles, la connexion par FedCM échoue et le bouton revient à la redirection.
   - Notez le **ID client** et le **code secret** (→ `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`).

> **Connexion** : « Se connecter avec Google » passe par FedCM (choix du compte par le navigateur, sans quitter la
> page) pour les comptes déjà rattachés ; sans FedCM (Firefox, Safari) ou en cas d'échec, par la redirection. Le
> rattachement et les autorisations Calendar / Gmail passent toujours par la redirection OAuth.

> Les URLs de prévisualisation des branches (`*.workers.dev`) fonctionnent pour tout sauf Google (Google exige des
> URI de redirection enregistrées à l'avance). Le login par mot de passe / École Directe y fonctionne normalement.

Les scopes sont demandés **à l'activation de chaque fonctionnalité** (autorisation incrémentale,
`include_granted_scopes=true`, `access_type=offline`, `prompt=consent`) : connexion = `openid email profile` ;
« Connecter Google Calendar » = `calendar.events` + `calendar.readonly` ; « Connecter Gmail » = `gmail.readonly` ;
`gmail.send` uniquement si vous activez l'envoi, `gmail.modify` uniquement si vous activez la modification. Si l'utilisateur décoche un scope, l'interface le signale et la
fonctionnalité reste désactivée.

## 2. Base de données D1

```bash
cd apps/api
pnpm exec wrangler login
pnpm exec wrangler d1 create panel-db
```

Reportez le `database_id` affiché dans `apps/api/wrangler.toml` (section `[[d1_databases]]`, valeur par défaut
`0000…`) puis commitez. Les migrations (`apps/api/migrations/*.sql`) sont appliquées automatiquement à chaque
déploiement de production par le script `deploy` (voir §3). En manuel :
`pnpm --filter @panel/api run db:migrate:remote`.

## 3. Déploiement par l'intégration Git de Cloudflare (Workers Builds)

Un seul dépôt, une seule branche de production, **deux projets Cloudflare** (Workers & Pages → _Create_ → _Import a repository_ ;
choisissez ce dépôt). **Créez et déployez l'API en premier** : le Worker `web` référence `panel-api` par Service Binding.

Le nom du Worker saisi dans Cloudflare doit être **identique** au `name` du `wrangler.toml` correspondant.

### Projet n°1 — API (`panel-api`)

| Paramètre                              | Valeur                                                                              |
| -------------------------------------- | ----------------------------------------------------------------------------------- |
| Nom du Worker                          | `panel-api`                                                                         |
| Répertoire racine                      | `apps/api`                                                                          |
| Branche de production                  | `production`                                                                        |
| Commande de build                      | `pnpm install --frozen-lockfile`                                                    |
| Commande de déploiement                | `pnpm run deploy` (= `wrangler d1 migrations apply DB --remote && wrangler deploy`) |
| Commande (branches non-prod)           | `pnpm exec wrangler versions upload`                                                |
| Chemins surveillés (build watch paths) | `apps/api/*`, `packages/shared/*`, `pnpm-lock.yaml`                                 |
| Variables de build                     | `NODE_VERSION=22`                                                                   |

Le jeton d'API utilisé par Workers Builds doit avoir la permission **Workers D1 : Edit** (le script `deploy`
applique les migrations en remote). Les migrations ne sont **jamais** appliquées pour les builds de branches
(`versions upload`) : n'utilisez pas de prévisualisation pour tester une migration destructive.

### Projet n°2 — Frontend (`panel-web`)

| Paramètre                    | Valeur                                              |
| ---------------------------- | --------------------------------------------------- |
| Nom du Worker                | `panel-web`                                         |
| Répertoire racine            | `apps/web`                                          |
| Branche de production        | `production`                                        |
| Commande de build            | `pnpm install --frozen-lockfile && pnpm run build`  |
| Commande de déploiement      | `pnpm exec wrangler deploy`                         |
| Commande (branches non-prod) | `pnpm exec wrangler versions upload`                |
| Chemins surveillés           | `apps/web/*`, `packages/shared/*`, `pnpm-lock.yaml` |
| Variables de build           | `NODE_VERSION=22`                                   |

**Résolution de `packages/shared` avec un répertoire racine** : le dépôt entier est cloné ; `pnpm install` lancé
depuis `apps/api` ou `apps/web` installe tout le workspace (il remonte jusqu'à `pnpm-workspace.yaml`) et
`@panel/shared` est consommé directement en TypeScript source (aucune étape de build intermédiaire).
C'est vérifié en CI et à la main : chaque app se build seule depuis son dossier
(`cd apps/web && pnpm install --frozen-lockfile && pnpm run build`, `cd apps/api && pnpm exec wrangler deploy --dry-run`).
Taille du bundle API : ≈ 335 Kio (73 Kio gzip), très en dessous des 3 Mo du plan gratuit.

> Prévisualisations de branche : l'URL de prévisualisation du Worker `web` relaie vers le Worker `api` **de
> production** (Service Binding) et donc vers la base de production. Aucune URL n'est codée en dur : l'origine est
> déduite de la requête (ou de `APP_URL` si défini).

### Releases et hotfix

Cloudflare ne déploie que la branche `production`. Fusionner dans `main` ou `dev` ne met rien en ligne.

- **Release** : un tag `vX.Y.Z` posé sur `main` (ou une release publiée depuis GitHub) avance `production` jusqu'à lui
  (`production.yml`).
- **Hotfix** : créer une branche depuis `production`, puis une pull request **vers `production`**. Sa fusion déploie le
  correctif seul et ouvre une pull request de `production` vers `main` (`sync-main.yml`). La fusionner avec un merge
  commit avant la prochaine release, sinon celle-ci est refusée.

Réglages, une seule fois :

1. Créer la branche : `git push origin origin/main:refs/heads/production`.
2. GitHub, Settings › Actions › General : cocher **Allow GitHub Actions to create and approve pull requests**.
3. GitHub, Settings › Rules : pour `production`, interdire la suppression et les force-push. Ne pas y exiger de pull
   request : le workflow de release ne pourrait plus avancer la branche.
4. Cloudflare, dans les deux projets, Settings › Builds : branche de production `production`.
5. Pour ne plus construire non plus les aperçus, y désactiver les builds des autres branches, **après** avoir retiré
   `Workers Builds: panel-web` des checks obligatoires de `main` : sans aperçu, ce check n'arrive jamais et bloque les
   pull requests.

## 4. Bindings, variables et secrets

**Worker `panel-api`**

| Nom                       | Type       | Description                                                                                                                                                                                                     |
| ------------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DB`                      | Binding D1 | Base `panel-db` (`wrangler.toml`)                                                                                                                                                                               |
| `ANDROID_RELEASES`        | Binding KV | Espace `panel-android` : APK et manifestes de l'application Android (`wrangler.toml`, [docs/android.md](docs/android.md))                                                                                       |
| `ENCRYPTION_KEY`          | **Secret** | Clé AES-256 en base64 (32 octets) : `openssl rand -base64 32`. **À sauvegarder : la perdre rend les jetons chiffrés illisibles.**                                                                               |
| `ENCRYPTION_KEY_PREVIOUS` | **Secret** | Optionnel. Ancienne clé, le temps d'un changement de clé ([procédure](docs/wiki/Configuration.md#changer-la-clé-de-chiffrement))                                                                                |
| `GOOGLE_CLIENT_ID`        | **Secret** | ID client OAuth Google                                                                                                                                                                                          |
| `GOOGLE_CLIENT_SECRET`    | **Secret** | Code secret OAuth Google                                                                                                                                                                                        |
| `DISABLE_GMAIL`           | Variable   | Optionnel. `true` désactive **uniquement Gmail** (menu, tableau de bord, routes `/api/gmail`, cron) ; Calendar et la connexion Google restent actifs                                                            |
| `APP_URL`                 | Variable   | Optionnel. Origine publique (`https://panel.tondomaine.fr`). Vide = origine de la requête                                                                                                                       |
| `ALLOWED_ORIGINS`         | Variable   | Optionnel. Origines supplémentaires acceptées pour le contrôle `Origin` (CSRF)                                                                                                                                  |
| `SYNC_BATCH_SIZE`         | Variable   | Utilisateurs synchronisés par exécution de cron (défaut `3`, limite de sous-requêtes du plan gratuit)                                                                                                           |
| `ADMIN_CONTACT_EMAIL`     | Variable   | Optionnel. Adresse de contact de l'administrateur, affichée dans la politique de confidentialité (`/privacy`) et à l'écran d'acceptation. Vide ou invalide = non affichée.                                      |
| `LOG_RETENTION_DAYS`      | Variable   | Rétention des logs (défaut `90`)                                                                                                                                                                                |
| `ED_API_BASE`             | Variable   | URL du **relais École Directe** sur votre VPS, ex. `https://relais.exemple.fr/v3` (§ « École Directe »). Vide = École Directe désactivé                                                                         |
| `ED_PROTOCOL`             | Variable   | Protocole École Directe : `web` (défaut) ou `mobile` (§ « Identifiants invalides »)                                                                                                                             |
| `ED_RELAY_KEY`            | **Secret** | Clé partagée avec le relais (valeur de `RELAY_KEY` sur le VPS)                                                                                                                                                  |
| `ED_WIREGUARD_CONF`       | **Secret** | Optionnel. Contenu complet d'un `.conf` WireGuard : le relais Netlify joint École Directe par ce serveur (§ « Sortir par un serveur WireGuard »)                                                                |
| `RELAY_QUEUE`             | Binding DO | File d'attente des appels au relais, utilisée seulement avec `ED_WIREGUARD_CONF` (`wrangler.toml`)                                                                                                              |
| `NETWORK_LIMITER`         | Binding    | Limite générale de l'API par réseau (`[[ratelimits]]` de `wrangler.toml`)                                                                                                                                       |
| `USER_LIMITER`            | Binding    | Limite générale de l'API par compte (`[[ratelimits]]` de `wrangler.toml`)                                                                                                                                       |
| `TURNSTILE_SITE_KEY`      | Variable   | Optionnel, avec le suivant. Réserve les connexions au site (Turnstile) et à l'application Android publiée (attestation) ([ordre à suivre](docs/wiki/Configuration.md#turnstile-et-attestation-de-lapplication)) |
| `TURNSTILE_SECRET_KEY`    | **Secret** | Clé secrète de Turnstile                                                                                                                                                                                        |
| `GITHUB_REPO`             | Variable   | Dépôt dont les releases sont annoncées dans l'application                                                                                                                                                       |
| `FCM_SERVICE_ACCOUNT`     | **Secret** | Optionnel. Compte de service Firebase (JSON), pour les notifications de l'application Android ([docs/android.md](docs/android.md#notifications-de-panel-firebase))                                              |
| `GITHUB_TOKEN`            | **Secret** | Optionnel. Jeton GitHub en lecture seule, pour annoncer les releases ([Versions et patch notes](docs/wiki/Configuration.md#versions-et-patch-notes))                                                            |
| `DISABLE_PRONOTE`         | Variable   | Optionnel. `true` désactive l'intégration **Pronote** (section des Paramètres, routes `/api/pronote`) ; École Directe n'est pas concerné                                                                        |
| `PRONOTE_ALLOWED_HOSTS`   | Variable   | Optionnel. Domaines Pronote acceptés en plus de `index-education.net`, séparés par des virgules (ex. `pronote.lycee.fr`), pour les établissements qui hébergent Pronote eux-mêmes                               |

```bash
cd apps/api
openssl rand -base64 32 | pnpm exec wrangler secret put ENCRYPTION_KEY
pnpm exec wrangler secret put GOOGLE_CLIENT_ID
pnpm exec wrangler secret put GOOGLE_CLIENT_SECRET
```

(ou dans le dashboard : Workers → panel-api → Settings → Variables and Secrets ; les secrets **d'exécution** sont
distincts des variables de _build_.)

**Worker `panel-web`** : binding de service `API` → `panel-api` et binding `ASSETS` (déclarés dans
`apps/web/wrangler.toml`). Aucun secret.

**Cron Triggers** (`apps/api/wrangler.toml`, UTC) : `*/15 * * * *` (Gmail), `5,20,35,50 * * * *` (analyse des mails
à répondre par l'IA de l'utilisateur, si elle est reliée, et rappel du soir en notification), `7,37 * * * *` (École Directe),
`30 3 * * *` (purge : logs et audit > 90 jours, sessions, états OAuth et rate limits expirés).

## 5. Domaine personnalisé et Cloudflare Access

1. Workers & Pages → `panel-web` → **Settings → Domains & Routes → Add → Custom domain** : `panel.tondomaine.fr`
   (la zone doit être sur Cloudflare). Ne branchez **pas** de domaine sur `panel-api`.
2. Renseignez l'URI de redirection Google (§1) avec ce domaine ; optionnellement `APP_URL=https://panel.tondomaine.fr`.
3. _Optionnel_ — **Cloudflare Access** : Zero Trust → Access → Applications → _Self-hosted_ sur `panel.tondomaine.fr`
   pour ajouter une première barrière (e-mail/OTP) devant l'application. L'authentification Panel reste indépendante.

## 6. Créer le premier compte admin

1. Ouvrez `https://panel.tondomaine.fr` : tant qu'aucun compte n'existe, vous êtes redirigé vers **/setup**.
2. Le **code d'accès**, généré aléatoirement (12 caractères, valable 60 min, à usage unique), est écrit dans les
   **logs du Worker API** : `pnpm exec wrangler tail panel-api` (puis rechargez /setup), ou dashboard Cloudflare →
   Workers → `panel-api` → **Logs** ; cherchez la ligne `[BOOTSTRAP] Code d'accès du premier administrateur : XXXX-XXXX-XXXX`.
   Seul son hash est stocké en base ; il n'est jamais écrit dans la table `logs`.
3. Saisissez le code, un nom d'utilisateur et un mot de passe (8 caractères minimum) → vous êtes admin et connecté. Ajoutez
   aussitôt la **double authentification (TOTP)**, obligatoire pour un admin (voir « Double authentification des
   administrateurs »).
4. Un **assistant de première connexion** s'ouvre : bienvenue, liaison École Directe, connexion Google (Calendar et
   Gmail), thème, densité et page d'accueil, double authentification TOTP (déjà faite pour un admin), visite guidée de
   l'interface, récapitulatif. Chaque étape peut être passée ; l'étape atteinte est enregistrée côté serveur (on
   reprend là où on s'était arrêté) et les liaisons déjà faites sont détectées. Paramètres → « Général »
   permet de le relancer (ou la visite seule).
5. Invitez les autres (Admin → Comptes → _Générer un lien d'invitation_). Si le relais École Directe est configuré,
   le lien propose d'abord de **créer le compte avec École Directe** : identifiant et mot de passe École Directe
   (QCM compris), et le compte Panel est créé au nom de l'élève, déjà rattaché, sans identifiant Panel à retenir
   (un mot de passe Panel peut être ajouté plus tard dans Paramètres → « Compte et sécurité »). Sinon, ou avec
   l'onglet « Compte Panel », ils choisissent un nom d'utilisateur et un mot de passe. Ils arrivent ensuite sur
   l'assistant, qui leur fait rattacher Google et/ou École Directe (aussi possible plus tard dans Paramètres →
   « Connexions »). Une connexion Google ou École Directe n'est acceptée que si l'identité est déjà
   rattachée à un compte **actif** (pas d'inscription automatique). Admin → Comptes indique l'état de l'assistant de
   chaque compte et propose « Réinitialiser la présentation » pour le relancer.

6. **Annonces** (Admin → Annonces) : un message diffusé à tous les utilisateurs, avec un titre, un texte brut (2 000
   caractères au plus), un niveau et une date d'expiration facultative. Les annonces actives non lues s'affichent à
   l'ouverture de l'application, l'une après l'autre, « Urgent » d'abord, puis « Important », puis « Information »
   (plus récente d'abord), dans une fenêtre d'EDP (bottom sheet sur téléphone) ; fermée, une annonce est marquée lue
   et ne revient plus. Une annonce **« Urgent »** se ferme seulement par « J'ai compris » (ni clic à côté, ni Échap,
   ni glissement) et reste en bandeau en haut de l'application tant qu'elle est active ; sa publication est
   confirmée. La liste se filtre par niveau, indique l'état (active, expirée, désactivée) et le nombre de lectures ;
   chaque annonce se modifie, se désactive, se réactive ou se supprime (après confirmation). Toutes ces actions vont
   au journal d'audit, niveau compris. Le cron de purge supprime les annonces expirées depuis plus de 30 jours (et
   leurs lectures).

Les comptes **créés avant** l'assistant (migration `0005`) ne le voient pas de force : leur état est « jamais proposé ».
Ils le lancent depuis les Paramètres, ou un administrateur le leur relance.

### Double authentification des administrateurs

- **Obligatoire** : un admin sans TOTP (nouveau, promu, ou déjà connecté lors de la mise à jour) voit l'écran « Double
  authentification » à la place de l'application tant qu'il ne l'a pas ajoutée. S'il n'a pas de mot de passe Panel
  (compte créé avec École Directe), il en crée d'abord un ; si sa connexion date de plus de 15 minutes, il doit se
  reconnecter avant.
- **Panel Admin** : les rubriques restent cachées jusqu'à la saisie d'un code, qui les ouvre toutes pendant
  **15 minutes**, pour cette session seulement. Les **invitations** restent accessibles sans code, sauf pour inviter un
  administrateur. Un code ne sert qu'une fois : après une connexion avec code, attendez le suivant.
- **Appareils de confiance** (Paramètres → « Compte et sécurité ») : un téléphone ou une tablette Android ajouté avec un
  code ouvre le panel Admin avec son empreinte ou son code de déverrouillage, sur le site (Chrome) et dans
  l'application. C'est redemandé à chaque ouverture. Le code TOTP reste utilisable partout, et c'est le seul moyen sur
  iPhone et ordinateur (voir [Sécurité](docs/wiki/Securite.md#appareils-de-confiance)).
- **À la connexion** : le code est demandé avec toutes les méthodes. Un admin peut désactiver cette demande (Paramètres →
  « Double authentification (TOTP) » → « Demander le code à la connexion ») ; le panel Admin demande toujours le code ou un appareil de confiance.
- **Changer de téléphone** : Paramètres → « Changer d'application » (mot de passe et code actuel). Les appareils de
  confiance sont alors retirés.

_Dépannage_ (téléphone perdu) : un autre admin crée un lien de mot de passe (Admin → Comptes), ce qui efface le TOTP et les
appareils de confiance.
Pour un **admin seul**, créez ce lien directement en base, depuis `apps/api` (remplacez `IDENTIFIANT` par le nom
d'utilisateur, en minuscules) :

```bash
TOKEN=$(openssl rand -hex 32)
HASH=$(printf %s "$TOKEN" | sha256sum | cut -d' ' -f1)   # macOS : shasum -a 256
pnpm exec wrangler d1 execute DB --remote --command "INSERT INTO invitations (id, token_hash, kind, target_user_id, created_at_ts, expires_at_ts) SELECT '$HASH', '$HASH', 'reset', user_id, unixepoch(), unixepoch() + 3600 FROM identities WHERE provider = 'password' AND provider_subject = 'IDENTIFIANT'"
echo "https://panel.tondomaine.fr/invite/$TOKEN"
```

Ouvrez le lien affiché (valable 1 h, à usage unique), choisissez un nouveau mot de passe, connectez-vous et ajoutez de
nouveau le TOTP. Aucune donnée n'est perdue.

## 7. Lancer en local

```bash
cd apps/api
cp .dev.vars.example .dev.vars          # puis renseignez ENCRYPTION_KEY (openssl rand -base64 32) et les clés Google
pnpm exec wrangler d1 migrations apply DB --local
pnpm run dev                            # wrangler dev → http://localhost:8787
```

Dans un second terminal :

```bash
cd apps/web
pnpm run dev                            # Vite → http://localhost:5173, proxy /api → :8787 (équivalent de la Service Binding)
```

Ouvrez <http://localhost:5173> (avec `APP_URL=http://localhost:5173` dans `.dev.vars`, qui sert aussi pour le
retour Google). Le code d'amorçage s'affiche dans le terminal de `wrangler dev`.

Pour tester la **vraie** chaîne (Worker `web` + Service Binding + assets) : lancez l'API (`wrangler dev --port 8787`),
puis `pnpm --filter @panel/web run dev:worker` (build + `wrangler dev --port 8788`) et ouvrez <http://localhost:8788>
(mettez alors `APP_URL=http://localhost:8788`). Les deux `wrangler dev` se découvrent via le registre local.

Commandes utiles : `pnpm run check` (format + lint + typecheck + tests), `pnpm test`, `pnpm run lint`,
`pnpm --filter @panel/api run test`.

## 8. Frontend : l'interface d'Ecole Directe Plus

Le frontend reprend l'interface d'**[Ecole Directe Plus](https://github.com/Magic-Fish-Labs/Ecole-Directe-Plus)** (EDP,
licence MIT) : mise en page en fenêtres, header et navigation, animations, thèmes clair et sombre, polices et version
mobile. L'application reste **Panel** (nom, logo et textes propres). Le plan détaillé est dans
[`docs/edp-refonte.md`](docs/edp-refonte.md).

| Route                                                   | Contenu                                                                                |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `/login`, `/invite/:token`, `/setup`                    | Connexion (compte Panel + TOTP, École Directe + QCM, Google), invitation, installation |
| `/app/:userId/dashboard`                                | Accueil d'EDP + agenda du jour, créneaux libres, tâches prioritaires, mails non lus    |
| `/app/:userId/grades`                                   | Notes d'EDP (périodes réelles, simulation, objectifs, graphiques, points forts, série) |
| `/app/:userId/homeworks` (`/tasks` y redirige)          | Cahier de texte d'EDP : devoirs et tâches mélangés, création, planification            |
| `/app/:userId/agenda`                                   | Agenda : emploi du temps d'EDP (couche Cours) + Google Calendar, créneaux, tâches      |
| `/app/:userId/messaging`, `/gmail`                      | Messagerie École Directe d'EDP + dossier Gmail                                         |
| `/app/:userId/settings/:section?`, `/account`, `/admin` | Paramètres (une sous-page par catégorie), compte (profil, licence), administration     |

`:userId` est l'index de l'élève (comptes parents : sélecteur de compte d'EDP, enregistré par `PUT /api/ecoledirecte/student`).
L'ancien `/app/:userId/timetable` (« Emploi du temps » d'EDP, retiré du header) redirige vers `/app/:userId/agenda`.

**Aucun appel direct à École Directe.** Le navigateur n'appelle que `/api/*` (même origine). `src/edp/data.ts` est le seul
module qui parle à `/api/ecoledirecte/*` ; il rend aux composants d'EDP les objets au format École Directe qu'ils
attendent. Le backend expose un endpoint explicite par fonctionnalité (notes, cahier de texte, emploi du temps,
messagerie, classeurs, vie scolaire, documents, téléchargements en streaming), garde le jeton côté serveur et répond
`409 reauth_required` quand il expire (le frontend ouvre alors la feuille de reconnexion d'EDP). Aucun identifiant
École Directe n'est stocké dans le navigateur ; seules les préférences d'affichage le sont (`localStorage`).

**Aucune ressource chargée depuis un autre domaine** : polices, Chart.js et confettis sont servis par notre origine ; le HTML des
messages est assaini par DOMPurify, qui retire aussi les ressources externes ; les mails
Gmail passent par le même assainissement, et leurs images distantes sont lues par l'API (`/api/gmail/image`, jeton chiffré
lié à l'utilisateur) : le navigateur ne contacte jamais l'expéditeur, qui peut toutefois savoir que le mail a été ouvert. Le test
`apps/web/test/no-external-domains.test.ts` vérifie qu'aucune URL absolue externe n'est présente dans `apps/web/src`,
hors liens de crédit et trois exceptions, seules requêtes externes du navigateur : Turnstile
(`challenges.cloudflare.com`, sur les pages de connexion, s'il est configuré), le test de connectivité
(`connectivitycheck.gstatic.com`, sans cookie ni référent, quand Panel ne répond pas) et la connexion Google par FedCM
(`accounts.google.com`, au clic sur le bouton).

### Hors ligne

L'application s'ouvre et reste consultable sans connexion (service worker `apps/web/sw/service-worker.ts`, construit en
`/sw.js` par `vite.config.ts` avec la liste des fichiers du build ; règles dans `apps/web/sw/policy.ts`) :

- **Coquille** (HTML, JS, CSS, polices, icônes) enregistrée à l'installation ; navigation réseau d'abord, repli sur la copie.
- **Données** : chaque lecture `GET /api/*` réussie est enregistrée (réseau d'abord, repli sur la copie si le réseau
  échoue, met plus de 10 s ou si le serveur répond 5xx). Ne sont **jamais** enregistrés : le jeton CSRF, l'ordre de
  rechargement, les redirections OAuth, les invitations, l'état de l'**IA reliée**, le **corps des mails Gmail** (comme côté serveur), les
  **fichiers téléchargés** et l'**administration**.
- **Préchargement** (`src/panel/offline/warmup.ts`, au plus toutes les 30 min, en fond) : session et intégrations,
  accueil, tâches, agenda des semaines −1 à +3, mails (liste), notes, cahier de textes (jours à venir et semaine en
  cours), emploi du temps, timeline, vie scolaire, documents, messages reçus et envoyés. Le contenu des messages École
  Directe n'est pas préchargé (l'ouvrir le marque comme lu).
- **Actions hors ligne** : cocher / décocher un devoir ou une tâche « Effectué » est gardé sur l'appareil
  (`src/edp/outbox.ts`, par compte), appliqué à l'affichage et envoyé au retour de la connexion. Les autres actions
  affichent « Vous êtes hors ligne : réessayez une fois la connexion rétablie. »
- **Indicateur** : notification d'EDP au passage hors ligne / en ligne et pastille « Hors ligne » (date des données,
  modifications en attente).
- **Confidentialité** : les données enregistrées sont effacées à la déconnexion (même hors ligne), quand le serveur
  refuse la session (expirée, fermée, compte désactivé) et au changement de compte.

Le service worker n'est actif qu'en production (`pnpm --filter @panel/web build` puis `vite preview`, qui relaie aussi
`/api` vers l'API factice).

### Notifications

Notifications push de l'application installée (Android, ordinateur, iPhone et iPad une fois Panel sur l'écran d'accueil),
activées appareil par appareil dans **Paramètres → Notifications** :

- **Alertes** : nouvelles notes (matière et intitulé, jamais la note), nouveaux devoirs et contrôles (matière et
  échéance), nouveaux mails Gmail non lus, rappel du soir à partir de 18 h (contrôles, devoirs et tâches du lendemain). Elles sont envoyées par les Cron Triggers : elles peuvent
  donc arriver avec du retard. Celles d'École Directe demandent une session valide ou le mot de passe enregistré.
  Pronote n'a pas de synchronisation planifiée : ni ses notes ni ses devoirs ne sont annoncés.
- **Fonctionnement** : Web Push standard (`apps/api/src/lib/webpush.ts`), sans variable à définir ; l'application Android
  passe par Firebase ([mise en place](docs/android.md#notifications-de-panel-firebase)), avec le même chiffrement. Les
  clés VAPID sont créées au premier usage et gardées chiffrées en base. Le contenu est chiffré pour l'appareil : le
  service du navigateur (Google, Mozilla, Apple, Microsoft) ne peut pas le lire.
- **Déconnexion** : l'appareil n'est plus abonné dès qu'il se déconnecte, est déconnecté à distance ou que le compte est
  désactivé.

### Application Android

`apps/android` est une application native (Kotlin, Jetpack Compose, Material 3 Expressive avec les couleurs du téléphone) qui
utilise la même API et sait se mettre à jour elle-même (nightly et releases construites par GitHub Actions). Construction, clé de signature, secrets à créer, publication et points à tester :
[docs/android.md](docs/android.md).

### Développer sans Cloudflare, Google ni École Directe

`apps/web/scripts/mock-api.mjs` est une API factice (données inventées) :

```bash
node apps/web/scripts/mock-api.mjs                                # http://localhost:8787
```

```bash
pnpm --filter @panel/web run dev                                  # http://localhost:5173, /api relayé vers :8787
```

Identifiants de démonstration : compte `demo` (tout mot de passe), `totp` (code `123456`) ; École Directe `eleve`, ou
`qcm` (bonne réponse : « Mars »). Variables : `MOCK_LOGGED_IN=0` (démarrer déconnecté), `MOCK_GOOGLE=0`, `MOCK_ED=0`,
`MOCK_ED_SERVER=0` (fonctionnalités désactivées), `MOCK_BOOTSTRAP=1` (première installation), `MOCK_ANNOUNCEMENTS=0`
(aucune annonce ; sinon une annonce non lue de chaque niveau, plus une expirée et une désactivée dans l'admin),
`MOCK_RELEASE=1` (nouvelle version à annoncer), `MOCK_PUSH=fail` (échec de la notification d'essai).
Pronote : `MOCK_PRONOTE=0` (désactivé), `MOCK_PRONOTE_LINKED=1` (déjà rattaché), `MOCK_PRONOTE_REAUTH=1` (session
expirée) ; au rattachement, l'identifiant `faux` est refusé et `pin` simule la double authentification. Les données
Pronote factices sont celles d'École Directe. Panel Admin : verrouillé au démarrage (code `123456`) ;
`MOCK_ADMIN_TOTP=0` affiche l'écran d'ajout du TOTP, `MOCK_ADMIN_PASSWORD=0` en plus la création du mot de passe,
`MOCK_REAUTH=1` la confirmation du mot de passe.

L'état de l'assistant est propre à chaque profil : `demo` (existant, tout est lié, assistant jamais proposé), `nouveau`
(compte neuf, rien n'est lié, assistant en cours), l'invité créé par `/invite/invitation-demo` (assistant en cours), et
`sam` (jamais proposé, cible de la réinitialisation par un administrateur). `MOCK_USER=u-new` connecte d'office un profil.

Avec l'API factice (lancée avec `MOCK_ANNOUNCEMENTS=0`, sinon les annonces s'ouvrent par-dessus les parcours) et Vite
lancés, `node apps/web/scripts/e2e-flows.mjs` (paquet `playwright` requis, hors CI) rejoue les
parcours principaux : les trois connexions (TOTP et QCM compris), invitation, assistant de première connexion (parcours
complet, tout passé, reprise après rechargement, relance, visite guidée), mail → tâche, devoir → planification →
agenda, administration ; il signale aussi toute requête vers un autre domaine.
`node apps/web/scripts/onboarding-shots.mjs [dossier]` prend les captures de l'assistant et de la visite (1920, 1440,
1280, 768, 375 et 960×540 en DPR 2, thèmes clair et sombre) et signale tout débordement horizontal. Il relance
l'assistant du compte `demo` : redémarrer l'API factice avant `e2e-flows.mjs`.

---

## Pronote (optionnel)

Pronote est une **seconde source scolaire, facultative** : École Directe reste la source par défaut. Chaque utilisateur
peut rattacher son espace Pronote dans **Paramètres → Connexions → Pronote** (adresse de l'espace, identifiant, mot de
passe, profil Élève ou Parent ; ou QR code de l'application mobile). Les écrans d'EDP (Cahier de textes, Notes, Emploi du temps, Vie scolaire, Messagerie)
affichent alors les données Pronote, converties côté API au format d'École Directe
(`apps/api/src/services/pronote-adapter.ts`). Si École Directe et Pronote sont rattachés tous les deux, École Directe
est affiché.

- Protocole : bibliothèque [pawnote](https://github.com/LiterateInk/Pawnote.js) (GPL-3.0), appelée directement depuis le
  Worker, sans relais.
- **Le mot de passe n'est jamais enregistré** : seul le jeton de reconnexion délivré par Pronote (équivalent de
  l'application mobile) est stocké, chiffré (table `pronote_accounts`, migration `0016`). Il change à chaque connexion ;
  s'il est refusé, l'app demande de se reconnecter.
- **Comptes d'ENT** (monlycée.net, etc.) : ils n'ont pas de mot de passe Pronote. Ils se rattachent avec le **QR code** de
  l'application mobile, affiché dans Pronote, et le code à 4 chiffres choisi en le générant. L'image est lue dans le
  navigateur ou sur le téléphone ; seul son texte est envoyé (`POST /api/pronote/link/qr`), et il n'est jamais enregistré.
- Les appels d'un même compte sont sérialisés (les sessions Pronote sont séquentielles) et la session est réutilisée
  quelques minutes ; les lectures passent par le même cache que celles d'École Directe.
- **Adresses acceptées** : le serveur ne contacte que les espaces hébergés par Index Éducation
  (`*.index-education.net`) et les domaines listés dans `PRONOTE_ALLOWED_HOSTS`. Chaque redirection est vérifiée, et
  les pièces jointes ne sont relayées que depuis ces mêmes domaines : Panel ne peut pas servir de relais vers une
  adresse quelconque.
- Les tâches créées depuis un devoir Pronote ont des références à part (`pronote:{élève}:{devoir}`), distinctes de
  celles d'École Directe.
- `DISABLE_PRONOTE=true` désactive l'intégration pour toute l'instance.

## École Directe : relais sur votre VPS

École Directe **refuse les requêtes issues des IP de Cloudflare Workers** (HTTP 403). Panel appelle donc École Directe
**à travers un petit relais que vous hébergez sur un VPS** (IP « normale ») : `deploy/ed-proxy` (Node.js sans
dépendance, ≈ 150 lignes, testé).

```
Worker panel-api ──HTTPS + x-relay-key──► VPS (Caddy ► ed-proxy) ──► https://api.ecoledirecte.com/v3/…
```

Le relais n'est **pas un proxy ouvert** : destination fixe (`api.ecoledirecte.com`), chemins limités à `/v3/`, clé
secrète obligatoire (comparée en temps constant), seuls quelques en-têtes transmis (`content-type`, `x-token`,
`x-gtk`, `2fa-token`, `cookie`), taille des corps et débit limités, et **aucun corps, en-tête, identifiant ni jeton
n'est journalisé**. Il voit pourtant les identifiants École Directe en transit : n'utilisez qu'un VPS de confiance.

### Installer le relais sur un VPS Ubuntu Server (22.04 / 24.04)

Prérequis : un VPS Ubuntu avec accès SSH root/sudo, un **nom de domaine** (ou sous-domaine, ex. `relais.exemple.fr`)
dont vous gérez le DNS, et les ports **80 et 443** ouverts chez l'hébergeur.

1. **DNS** : créez un enregistrement `A` (et `AAAA` si IPv6) `relais.exemple.fr` → IP du VPS. Attendez la
   propagation (`dig +short relais.exemple.fr` doit renvoyer l'IP du VPS). Pas de proxy Cloudflare (nuage orange) sur
   cet enregistrement : DNS seul.
2. **Récupérer le code sur le VPS** :
   ```bash
   ssh root@IP_DU_VPS
   apt-get update && apt-get install -y git
   git clone https://github.com/Codinglynks/dashboard.git   # dépôt privé : identifiant GitHub + jeton d'accès personnel (PAT) comme mot de passe
   cd dashboard/deploy/ed-proxy
   ```
3. **Installer** (Node.js 22, Caddy avec HTTPS automatique Let's Encrypt, service systemd durci, pare-feu `ufw`
   SSH+80+443, clé générée aléatoirement) :
   ```bash
   sudo ./install.sh relais.exemple.fr
   ```
   Le script est idempotent (relançable pour mettre à jour ; la clé existante est conservée) et affiche à la fin les
   deux valeurs à reporter dans Cloudflare.
4. **Reporter dans Cloudflare** (Workers & Pages → `panel-api` → Settings → Variables and Secrets) :
   - variable `ED_API_BASE` = `https://relais.exemple.fr/v3`
   - **secret** `ED_RELAY_KEY` = la clé affichée (`sudo grep RELAY_KEY /etc/ed-proxy.env` pour la relire)

   `ED_API_BASE` est déclarée dans `apps/api/wrangler.toml` (`[vars]`) : mettez-y aussi la valeur puis commitez, sinon
   chaque déploiement remplace celle du dashboard par celle du fichier. Les variables absentes du fichier
   (`keep_vars = true`) et les **secrets** sont conservés.

5. **Tester** :
   ```bash
   curl -s https://relais.exemple.fr/healthz                      # {"ok":true}
   curl -s -o /dev/null -w '%{http_code}\n' -X POST https://relais.exemple.fr/v3/login.awp   # 401 (clé absente)
   curl -s -X POST "https://relais.exemple.fr/v3/login.awp?v=4.75.0" \
     -H "x-relay-key: $(sudo grep ^RELAY_KEY= /etc/ed-proxy.env | cut -d= -f2-)" \
     -d 'data={"identifiant":"inconnu.test","motdepasse":"x","isReLogin":false,"uuid":"","fa":[]}'
   # → {"code":505, … "Identifiant et/ou mot de passe invalide !" …}  = le relais joint bien École Directe
   ```
6. Dans Panel : **Paramètres → Connexions → École Directe** (rattachement, QCM, synchro) ; l'onglet « École Directe » de la page de
   connexion apparaît. Le login par École Directe est **vérifié par le serveur** (le relais fait l'appel réel).

### Sans VPS : relais sur Netlify Functions (gratuit)

`deploy/ed-proxy/netlify/functions/relay.mjs` sert la même logique (`handler.mjs`) sur Netlify Functions, qui tourne
sur AWS Lambda (IP hors Cloudflare). Ce sont des IP de datacenter : École Directe peut aussi les refuser (étape 4).

1. Générer une clé : `openssl rand -base64 36`.
2. <https://app.netlify.com> → **Add new project → Import an existing project** → dépôt GitHub du projet ;
   **Base directory** : `deploy/ed-proxy` (le reste est lu dans `deploy/ed-proxy/netlify.toml`). Dans **Project
   configuration → Environment variables**, ajouter `RELAY_KEY` = la clé, puis redéployer.
3. Cloudflare (`panel-api`) : `ED_API_BASE` = `https://<projet>.netlify.app/v3` et secret `ED_RELAY_KEY` = la clé.
4. Vérifier : `curl -s -X POST https://<projet>.netlify.app/v3/login.awp -H "x-relay-key: <clé>"` doit répondre un
   JSON d'École Directe ; un 403 signifie qu'École Directe bloque aussi ces IP.

### Sortir par un serveur WireGuard (relais Netlify)

Si École Directe refuse les IP de Netlify, le relais peut la joindre par un serveur WireGuard. Un Worker ne peut pas ouvrir ce
tunnel lui-même (pas d'UDP sortant) : il envoie le `.conf` au relais, qui ouvre le tunnel le temps de la requête.

```
Worker panel-api ──HTTPS──► Netlify (relay.mjs ► wireguard-tunnel) ══UDP══► serveur WireGuard ──► api.ecoledirecte.com
```

1. **Mettre le relais à jour d'abord**, avec build : il compile `deploy/ed-proxy/wireguard` ([Go](https://go.dev/dl/) ≥ 1.24 si le
   build est fait sur votre machine).
   ```bash
   cd deploy/ed-proxy && npx netlify-cli deploy --build --prod
   ```
2. **Déployer `panel-api`**, puis y ajouter le secret `ED_WIREGUARD_CONF` avec tout le contenu du `.conf` :
   ```bash
   cd apps/api && pnpm exec wrangler secret put ED_WIREGUARD_CONF < /chemin/vers/panel.conf
   ```

Pour revenir à une sortie directe, supprimer le secret.

- **Réserver ce `.conf` à Panel** : utilisé en même temps sur un autre appareil, les deux connexions se coupent.
- Un seul `[Peer]`, dont `AllowedIPs` couvre École Directe (`0.0.0.0/0`). `DNS`, `PostUp`, etc. sont ignorés.
- Les appels passent un par un (Durable Object `RelayQueue`) : École Directe est plus lente qu'en direct.
- Tunnel en échec : la requête n'est **jamais** envoyée en direct. La raison (sans clé) est dans les logs de la fonction Netlify,
  lignes `wireguard : …`.
- Le `.conf` contient une clé privée et transite par Netlify à chaque appel (HTTPS, jamais journalisé). Le serveur WireGuard, lui,
  ne voit que du trafic chiffré vers École Directe.
- Non pris en charge par le relais VPS (`server.mjs`) : y configurer WireGuard sur la machine.

### Installation manuelle (équivalent du script)

```bash
# Node.js 22
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo bash - && sudo apt-get install -y nodejs
# Caddy : https://caddyserver.com/docs/install#debian-ubuntu-raspbian
sudo install -d /opt/ed-proxy && sudo cp server.mjs /opt/ed-proxy/
sudo cp ed-proxy.service /etc/systemd/system/
sudo sh -c 'umask 077; printf "RELAY_KEY=%s\nPORT=18080\nHOST=127.0.0.1\nTRUST_PROXY=1\n" "$(openssl rand -base64 36)" > /etc/ed-proxy.env'
sudo cp Caddyfile.example /etc/caddy/Caddyfile && sudoedit /etc/caddy/Caddyfile      # votre domaine
sudo systemctl daemon-reload && sudo systemctl enable --now ed-proxy && sudo systemctl reload caddy
sudo ufw allow OpenSSH && sudo ufw allow 80,443/tcp && sudo ufw enable
```

### Exploitation

| Besoin                     | Commande                                                                                                                        |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| État / logs (sans secrets) | `systemctl status ed-proxy` · `journalctl -u ed-proxy -f`                                                                       |
| Mettre à jour              | `cd dashboard && git pull && cd deploy/ed-proxy && sudo ./install.sh relais.exemple.fr`                                         |
| Changer la clé             | `sudoedit /etc/ed-proxy.env` → `sudo systemctl restart ed-proxy`, puis mettre à jour le secret `ED_RELAY_KEY`                   |
| Variables du relais        | `PORT`, `HOST`, `RELAY_KEY` (≥ 24 car.), `TRUST_PROXY` (1 derrière Caddy), `RATE_LIMIT_PER_MINUTE` (défaut 120), `UPSTREAM_URL` |
| Tests du relais            | `pnpm --filter @panel/ed-proxy run test` (aussi exécutés par `pnpm test` et la CI)                                              |

Si Caddy refuse de démarrer : `sudo caddy validate --config /etc/caddy/Caddyfile` donne l'erreur exacte, et
`sudo journalctl -u caddy -n 40 --no-pager` les logs. Le fichier doit simplement contenir
`votre.domaine { reverse_proxy 127.0.0.1:18080 }`.

Si le journal du service indique `EADDRINUSE` : un autre programme utilise déjà le port (`sudo ss -tlnp | grep :18080`).
Le script choisit automatiquement un port libre ; à la main, changez `PORT` dans `/etc/ed-proxy.env` **et** le port du
`reverse_proxy` dans `/etc/caddy/Caddyfile`, puis `sudo systemctl restart ed-proxy caddy`.

### « Identifiants invalides » alors qu'ils sont corrects : diagnostic sur le VPS

École Directe a deux « dialectes » : le protocole **web** (celui du site, utilisé par
[hacf-fr/ecoledirecte_api](https://github.com/hacf-fr/ecoledirecte_api), `ED_PROTOCOL="web"`, défaut) et le protocole
**mobile** (celui de l'application, utilisé par [BlocksHub/BlocksDirecte](https://github.com/BlocksHub/BlocksDirecte),
`ED_PROTOCOL="mobile"`). Panel implémente les deux en TypeScript (`apps/api/src/integrations/ecoledirecte.ts`).
Pour savoir lequel accepte **votre** compte, testez directement depuis le VPS (une tentative par protocole, rien n'est
affiché de secret ni enregistré) :

```bash
cd ~/dashboard && git pull && cd deploy/ed-proxy
node tools/ed-login-test.mjs            # demande l'identifiant et le mot de passe (saisie masquée)
```

Lecture du résultat : `✅ connexion acceptée` ou `✅ … double authentification (QCM) demandée` = ce protocole accepte
votre compte ; `❌ identifiants refusés (505)` pour tous = identifiant (≠ e-mail) ou mot de passe à vérifier sur
ecoledirecte.com. Si seul « mobile » réussit, mettez `ED_PROTOCOL = "mobile"` dans `apps/api/wrangler.toml` et commitez.
**Mettez aussi le relais à jour** après un `git pull` (il transmet désormais `origin`, `referer`, `user-agent`,
`accept-language`) : `sudo ./install.sh silverlantern610.ddns.net` (la clé est conservée).

Diagnostic côté Panel : le message « Le relais École Directe a refusé la clé » (`ecoledirecte_relay`) signifie que
`ED_RELAY_KEY` ≠ `RELAY_KEY` ; « École Directe a refusé la requête (HTTP 403/429) » signifie qu'École Directe bloque
aussi l'IP de votre VPS (essayez un autre hébergeur/une IP résidentielle).

## Sécurité — ce qui est en place

- **Sessions** : cookie `HttpOnly` + `Secure` + `SameSite=Lax` (préfixe `__Host-` en HTTPS), stockées en D1 sous forme
  hachée (SHA-256), expiration 14 jours, déconnexion qui détruit la session, désactivation d'un compte = sessions coupées.
- **CSRF** sur **toutes** les mutations : contrôle d'`Origin` + double-submit (`X-CSRF-Token` = cookie) + liaison à la
  session. Un test énumère automatiquement toutes les routes pour le vérifier.
- **TOTP des administrateurs** : obligatoire, et redemandé par le panel Admin (15 minutes, par session). Le contrôle est
  fait par l'API : toute route `/api/admin/*` est verrouillée par défaut, sauf le déverrouillage et les invitations (un
  test énumère les routes). Un code ne sert qu'une fois. Un admin ne peut pas détacher son mot de passe, dont dépend le
  TOTP. Les déverrouillages vont au journal d'audit, les échecs dans les logs.
- **Clients officiels** (facultatif) : connexions réservées au site (Turnstile invisible) et à l'application Android publiée
  (attestation matérielle) ; voir [Sécurité](docs/wiki/Securite.md#clients-officiels).
- **Appareils de confiance** : WebAuthn, avec une clé créée dans la puce du téléphone. L'API n'en accepte une que si Android
  prouve où elle est (attestation matérielle signée par Google), donc jamais une clé synchronisée ou enregistrée dans un
  gestionnaire de mots de passe.
- **Actions sensibles** : rattacher ou détacher une méthode de connexion, activer le TOTP demandent une connexion de moins de
  15 minutes, ou la confirmation du mot de passe (`POST /api/account/reauth`).
- **Rate limiting** (D1) sur toutes les routes de connexion : par réseau (IPv4 ou /64 IPv6), par identifiant depuis ce
  réseau et par identifiant (login, TOTP, École Directe, amorçage, invitations, OAuth).
- **Limites générales de l'API** (`[[ratelimits]]` de `apps/api/wrangler.toml`, sans écriture en base) : 300 requêtes par minute
  et par compte, 900 par réseau.
- **Limites des appels à École Directe** (`apps/api/src/lib/ed-limits.ts`, D1) : tout Panel y passe par une seule adresse IP. Chaque
  appel réel est compté par compte, par réseau et pour tout Panel ; au-delà, la copie en cache est servie, sinon une 429.
  Valeurs : [Sécurité](docs/wiki/Securite.md#appels-à-école-directe).
- **Mots de passe** : PBKDF2-SHA256, sel aléatoire, **100 000 itérations** (maximum accepté par Workers) ;
  **secrets** (jetons Google, jeton École Directe, secret TOTP), **notes École Directe** et **réponses École Directe**
  mises en cache (`ed_cache`, 7 jours au plus, vidé au détachement) chiffrés en **AES-256-GCM** (`ENCRYPTION_KEY`),
  chaque valeur étant liée à son compte.
- **Mot de passe École Directe** : jamais conservé par défaut. Au rattachement, la case « Enregistrer le mot de passe »
  (opt-in, après un avertissement) le garde chiffré avec le jeton, pour une **reconnexion automatique** quand le jeton
  expire (sans QCM grâce au jeton « appareil de confiance »). Une seule tentative : refusé par École Directe, il est
  effacé. `DELETE /api/ecoledirecte/password` (Paramètres → « Oublier ») le supprime.
- **OAuth Google** : flux code côté serveur, `state` à usage unique lié au navigateur, **PKCE (S256)**, vérification de
  l'`aud`/`iss`/`exp` de l'id_token, identification par le claim **`sub`** (jamais par l'e-mail).
- **Isolation** : toutes les tables métier portent `user_id` et chaque requête filtre dessus ; tests dédiés.
  L'admin **ne voit jamais** tâches, mails, agenda ou notes (aucun endpoint admin ne lit ces tables).
- **Annonces** : texte brut, longueur bornée (zod), affiché sans interprétation HTML ; niveau contraint en SQL
  (`CHECK`) et par le schéma partagé.
- **Logs** : jamais de mot de passe, jeton, réponse au QCM, contenu ou objet de mail (masquage par nom de champ +
  test de non-fuite sur un parcours complet).
- **Mails** : seules les métadonnées (expéditeur, destinataire, objet, date, libellés, présence de pièces jointes) sont mises en cache ; le corps est chargé à
  l'ouverture et n'est jamais stocké ; le HTML est assaini par DOMPurify avant affichage,
  et les images distantes passent par l'API.

## Crédits

L'interface est basée sur **[Ecole Directe Plus](https://github.com/Magic-Fish-Labs/Ecole-Directe-Plus)** (Copyright (c)
2024 Magic-Fish), publiée sous **licence MIT**. Le code repris est dans `apps/web/src/vendor/edp/`, avec le texte de la
licence (`LICENSE.md`) et la liste des modifications apportées par Panel (`NOTICE.md` : commit repris, parties non reprises,
changements). La page Compte de l'application le mentionne aussi. Panel n'est ni Ecole Directe Plus ni affilié à ses
auteurs ; ni l'un ni l'autre n'est affilié à École Directe ou à Aplim.

Polices : Inter (SIL Open Font License, paquet `@fontsource-variable/inter`) et Luciole (© Laurent Bourcellier & Jonathan
Perez, CC BY 4.0).

## Limites connues

- **Pronote** : connexion par identifiants Pronote ou par QR code (pas de connexion directe par ENT/CAS ; la double
  authentification Pronote renvoie un message explicite). Messagerie en lecture seule (discussions dans la boîte
  de réception, sans dossiers ni archivage), pas de fil d'actualité, de documents ni de synchronisation par le cron.
  Connexion et lectures validées sur l'espace de démonstration (Pronote 2026.2.9), élève et parent, grâce au correctif
  `patches/pawnote@1.6.2.patch` ; le QR code et la reconnexion par jeton ne peuvent pas y être validés (la démonstration
  les refuse). Si Pronote refusait les IP de Cloudflare, il faudrait un relais comme pour École Directe.
- **Envoi de messages École Directe** (`messages.awp?verbe=post` et `messagerie/contacts/*.awp`, dans
  `packages/shared/src/ed-protocol.ts`) : format non documenté, validé contre des mocks, pas sur un compte réel. Un refus
  s'affiche dans la fenêtre d'envoi ; `sendMessagePayload` est alors le seul endroit à corriger. Sans pièce jointe.
- **Emploi du temps École Directe** (`/E/{id}/emploidutemps.awp`, dans `packages/shared/src/ed-protocol.ts`) : ce chemin et
  le format des champs (`start_date`, `end_date`, `matiere`, `salle`, `prof`, `isAnnule`) sont issus de la documentation
  communautaire, pas vérifiés sur un compte réel. Si l'affichage est vide ou en erreur, vérifiez-les d'abord.

- **École Directe** : API privée non officielle, susceptible de changer sans préavis. Le protocole (chemins, parsing)
  est dans `packages/shared/src/ed-protocol.ts` (constante `ED_API_VERSION`), le client dans
  `apps/api/src/integrations/ecoledirecte.ts`. Le comportement réel n'a pas pu être testé avec de vrais identifiants : il
  est validé contre des mocks (le protocole a été vérifié à la main depuis une IP hors Cloudflare avec de faux
  identifiants). Il faut un VPS dont l'IP n'est pas bloquée par École Directe.
- **Sans mot de passe stocké**, la synchro École Directe ne fonctionne que tant que le jeton École Directe est valide ;
  à son expiration l'app l'indique (« Reconnecter ») et le cron arrête d'essayer. Un QCM est redemandé à chaque connexion
  (hors reconnexion depuis Paramètres, qui réutilise le jeton « appareil de confiance »).
- **Plan gratuit** : 50 sous-requêtes par invocation → le cron traite `SYNC_BATCH_SIZE` (3) utilisateurs par source et
  par exécution, en rotation équitable ; 10 ms de CPU par requête (PBKDF2 natif via WebCrypto, calcul de créneaux léger).
- Pas de Pub/Sub (Gmail est synchronisé par `history.list` toutes les 15 min), pas de découpage automatique d'une
  tâche plus longue que le plus long créneau, un seul calendrier (`primary`), pas de codes de secours TOTP.
- Hors périmètre : Collabora/documents, Google Drive, IMAP, Pub/Sub (l'architecture modulaire — `integrations/` +
  `services/` — permet de les ajouter).
