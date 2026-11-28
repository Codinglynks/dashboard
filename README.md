# Panel — tableau de bord perso (tâches, Google Calendar, Gmail, École Directe)

Panel regroupe au même endroit : vos **tâches** (manuelles, importées d'École Directe ou créées depuis un mail),
votre **agenda Google**, vos **mails Gmail** et vos **devoirs / notes École Directe**, avec le calcul de vos
**créneaux libres** et la proposition de planification des tâches. Multi-utilisateur, sur invitation uniquement.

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
  src/routes/        auth, account, google, ecoledirecte, tasks, calendar, gmail, dashboard, admin
  src/services/      logique métier (créneaux libres, planification, synchros, bootstrap…)
  src/integrations/  clients Google/Gmail/Calendar et École Directe (isolés, mockables)
  src/lib/           crypto, sessions, CSRF, rate limiting, logs, TOTP
  src/db/            accès D1            migrations/   migrations SQL versionnées
apps/web/        Frontend (projet Cloudflare n°2, racine = apps/web) + worker/index.ts (relais /api/*)
packages/shared/ schémas zod et types partagés (consommé en TypeScript source, sans étape de build)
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
     `https://www.googleapis.com/auth/gmail.readonly` et `https://www.googleapis.com/auth/gmail.send`.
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
   - Notez le **ID client** et le **code secret** (→ `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`).

> Les URLs de prévisualisation des branches (`*.workers.dev`) fonctionnent pour tout sauf Google (Google exige des
> URI de redirection enregistrées à l'avance). Le login par mot de passe / École Directe y fonctionne normalement.

Les scopes sont demandés **à l'activation de chaque fonctionnalité** (autorisation incrémentale,
`include_granted_scopes=true`, `access_type=offline`, `prompt=consent`) : connexion = `openid email profile` ;
« Connecter Google Calendar » = `calendar.events` + `calendar.readonly` ; « Connecter Gmail » = `gmail.readonly` ;
`gmail.send` uniquement si vous activez l'envoi. Si l'utilisateur décoche un scope, l'interface le signale et la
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

Un seul dépôt, une seule branche, **deux projets Cloudflare** (Workers & Pages → _Create_ → _Import a repository_ ;
choisissez ce dépôt). **Créez et déployez l'API en premier** : le Worker `web` référence `panel-api` par Service Binding.

Le nom du Worker saisi dans Cloudflare doit être **identique** au `name` du `wrangler.toml` correspondant.

### Projet n°1 — API (`panel-api`)

| Paramètre                              | Valeur                                                                              |
| -------------------------------------- | ----------------------------------------------------------------------------------- |
| Nom du Worker                          | `panel-api`                                                                         |
| Répertoire racine                      | `apps/api`                                                                          |
| Branche de production                  | `main`                                                                              |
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
| Branche de production        | `main`                                              |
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

## 4. Bindings, variables et secrets

**Worker `panel-api`**

| Nom                    | Type       | Description                                                                                                                       |
| ---------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `DB`                   | Binding D1 | Base `panel-db` (`wrangler.toml`)                                                                                                 |
| `ENCRYPTION_KEY`       | **Secret** | Clé AES-256 en base64 (32 octets) : `openssl rand -base64 32`. **À sauvegarder : la perdre rend les jetons chiffrés illisibles.** |
| `GOOGLE_CLIENT_ID`     | **Secret** | ID client OAuth Google                                                                                                            |
| `GOOGLE_CLIENT_SECRET` | **Secret** | Code secret OAuth Google                                                                                                          |
| `APP_URL`              | Variable   | Optionnel. Origine publique (`https://panel.tondomaine.fr`). Vide = origine de la requête                                         |
| `ALLOWED_ORIGINS`      | Variable   | Optionnel. Origines supplémentaires acceptées pour le contrôle `Origin` (CSRF)                                                    |
| `SYNC_BATCH_SIZE`      | Variable   | Utilisateurs synchronisés par exécution de cron (défaut `3`, limite de sous-requêtes du plan gratuit)                             |
| `LOG_RETENTION_DAYS`   | Variable   | Rétention des logs (défaut `90`)                                                                                                  |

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

**Cron Triggers** (`apps/api/wrangler.toml`, UTC) : `*/15 * * * *` (Gmail), `7,37 * * * *` (École Directe),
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
3. Saisissez le code, un nom d'utilisateur et un mot de passe (12 caractères minimum) → vous êtes admin et connecté.
4. **Activez la double authentification TOTP** (Réglages → Sécurité) — fortement recommandé.
5. Invitez les autres (Admin → Comptes → _Générer un lien d'invitation_). Ils créent leur compte puis rattachent
   Google et/ou École Directe dans Réglages → « Méthodes de connexion ». Une connexion Google ou École Directe
   n'est acceptée que si l'identité est déjà rattachée à un compte **actif** (pas d'inscription automatique).

_Dépannage_ (TOTP perdu, admin verrouillé) : un autre admin peut réinitialiser le mot de passe (ce qui efface le TOTP).
En dernier recours : `pnpm exec wrangler d1 execute DB --remote --command "DELETE FROM users"` repasse l'instance en
mode « premier admin » (⚠️ supprime tout).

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

---

## École Directe : appels depuis le navigateur via Corsfix

École Directe refuse les requêtes issues des IP des datacenters, **Cloudflare Workers compris** (HTTP 403). Panel
fait donc les appels **depuis votre navigateur** (votre IP), et n'envoie au serveur que le résultat.

**Librairie** : le client navigateur s'appuie sur [BlocksDirecte](https://github.com/BlocksHub/BlocksDirecte)
(`@blockshub/blocksdirecte`, épinglée en **0.0.10-alpha** : la 0.0.9-alpha — tag `latest` — a un bug de récursion infinie
dans les modules devoirs/notes). Elle parle le protocole de l'application mobile (`v=8.0.0`, champs `cn`/`cv`, en-tête
`2fa-token`) ; `apps/web/src/ed/client.ts` l'adapte (shim `Buffer`, interception de `fetch` limitée aux URLs
`api.ecoledirecte.com` pour les router par Corsfix, réessai sur 502/503/504, détection du jeton expiré).
Elle est en alpha : à surveiller. Le serveur garde son propre client (`apps/api/src/integrations/ecoledirecte.ts`,
protocole web) pour les modes relais / clé Corsfix.

**Transport** (variable `ED_PROXY` du Worker `panel-api`, `corsfix` par défaut dans `wrangler.toml`) :

- `ED_PROXY=corsfix` : le navigateur utilise le **SDK Corsfix** ([npm `corsfix`](https://www.npmjs.com/package/corsfix)),
  palier **gratuit sans inscription** (10 Mo/mois par domaine, 60 requêtes/min par IP, 1 utilisateur simultané).
  Aucune extension nécessaire. Si la limite est atteinte, l'app l'indique (`Limite gratuite Corsfix atteinte`).
  Le CSP de l'app autorise `connect-src https://proxy.corsfix.com https://api.ecoledirecte.com`.
- vide : appels directs, avec une extension **anti-CORS** activée pour `api.ecoledirecte.com` uniquement.
- `ED_API_BASE=https://relais.exemple.fr/v3` : relais HTTPS à vous (le serveur peut alors aussi joindre École Directe).

Le palier gratuit de Corsfix n'est ouvert qu'au SDK navigateur : **le serveur ne s'en sert pas**. Côté serveur, Corsfix
exige un plan payant : secret `CORSFIX_API_KEY` (clé `cfx_…`, en-tête `x-corsfix-key`, jamais dans le dépôt) ; avec
clé + plan, la connexion « serveur » (vérifiée) et le cron École Directe redeviennent disponibles.

**Utilisation** : Réglages → carte **École Directe** → identifiant/mot de passe (et QCM). Le mot de passe va
**directement du navigateur à École Directe (via Corsfix)** : il ne transite jamais par le serveur Panel et n'est jamais
enregistré. La synchro (devoirs, notes) tourne dans le navigateur : bouton « Synchroniser » et automatiquement à
l'ouverture de l'app (si la dernière date de plus de 30 min). Le jeton École Directe est gardé dans `sessionStorage`
(effacé à la fermeture de l'onglet). Le **cron ne synchronise pas** ces comptes.

### ⚠️ Connexion à Panel par École Directe : confiance accordée au navigateur

Avec `ED_TRUST_BROWSER_LOGIN` (`true` par défaut dans `wrangler.toml`), l'onglet « École Directe » de la page de
connexion fonctionne sans accès serveur à École Directe : **le navigateur s'authentifie auprès d'École Directe et
annonce au serveur le compte obtenu ; le serveur le croit**, car il ne peut pas le vérifier. Conséquence : **quiconque
connaît l'identifiant de compte École Directe (un entier facilement devinable) d'un utilisateur rattaché peut se
connecter à sa place**, en envoyant une requête forgée à `POST /api/auth/ecoledirecte/browser-login`.

Garde-fous en place : option explicite (vide = désactivée), **comptes admin exclus** (`true`) sauf `all`, rate limiting par
IP et par compte annoncé, comptes désactivés refusés, chaque connexion journalisée (`login_trusted_browser`, niveau
`warn`). À réserver à un usage où ce risque est acceptable ; sinon videz la variable (la connexion se fait alors par
mot de passe + TOTP ou Google, et les comptes rattachés depuis le navigateur ne servent qu'à l'import). Une identité
rattachée depuis le navigateur porte le sujet `ed:<id École Directe>` (unique : un compte ED = un utilisateur Panel).

## Sécurité — ce qui est en place

- **Sessions** : cookie `HttpOnly` + `Secure` + `SameSite=Lax` (préfixe `__Host-` en HTTPS), stockées en D1 sous forme
  hachée (SHA-256), expiration 14 jours, déconnexion qui détruit la session, désactivation d'un compte = sessions coupées.
- **CSRF** sur **toutes** les mutations : contrôle d'`Origin` + double-submit (`X-CSRF-Token` = cookie) + liaison à la
  session. Un test énumère automatiquement toutes les routes pour le vérifier.
- **Rate limiting** (D1) sur toutes les routes de connexion : par IP et par identifiant (login, TOTP, École Directe,
  amorçage, invitations, OAuth).
- **Mots de passe** : PBKDF2-SHA256, sel aléatoire, **100 000 itérations** (maximum accepté par Workers) ;
  **secrets** (jetons Google, jeton École Directe, secret TOTP) chiffrés en **AES-256-GCM** (`ENCRYPTION_KEY`).
- **OAuth Google** : flux code côté serveur, `state` à usage unique lié au navigateur, **PKCE (S256)**, vérification de
  l'`aud`/`iss`/`exp` de l'id_token, identification par le claim **`sub`** (jamais par l'e-mail).
- **Isolation** : toutes les tables métier portent `user_id` et chaque requête filtre dessus ; tests dédiés.
  L'admin **ne voit jamais** tâches, mails, agenda ou notes (aucun endpoint admin ne lit ces tables).
- **Logs** : jamais de mot de passe, jeton, réponse au QCM, contenu ou objet de mail (masquage par nom de champ +
  test de non-fuite sur un parcours complet).
- **Mails** : seules les métadonnées (expéditeur, objet, date, non lu) sont mises en cache ; le corps est chargé à
  l'ouverture et n'est jamais stocké ; rendu en texte brut (pas de HTML).

## Limites connues

- **École Directe** : API privée non officielle, susceptible de changer sans préavis. Le protocole (chemins, parsing)
  est dans `packages/shared/src/ed-protocol.ts` (constante `ED_API_VERSION`) pour l'intégration serveur ; le client
  navigateur utilise la librairie BlocksDirecte (`apps/web/src/ed/client.ts`). Le comportement réel n'a pas pu être testé sans identifiants : il est validé uniquement contre
  des mocks (le protocole a été vérifié à la main depuis une IP hors Cloudflare avec de faux identifiants).
- **Sans mot de passe stocké**, la synchro École Directe ne fonctionne que tant que le jeton École Directe est valide ;
  à son expiration l'app l'indique (« Reconnecter ») et le cron arrête d'essayer. Un QCM est redemandé à chaque connexion
  (hors reconnexion depuis Réglages, qui réutilise le jeton « appareil de confiance »).
- **Plan gratuit** : 50 sous-requêtes par invocation → le cron traite `SYNC_BATCH_SIZE` (3) utilisateurs par source et
  par exécution, en rotation équitable ; 10 ms de CPU par requête (PBKDF2 natif via WebCrypto, calcul de créneaux léger).
- Pas de Pub/Sub (Gmail est synchronisé par `history.list` toutes les 15 min), pas de découpage automatique d'une
  tâche plus longue que le plus long créneau, un seul calendrier (`primary`), pas de codes de secours TOTP.
- Hors périmètre : Collabora/documents, Google Drive, IMAP, Pub/Sub (l'architecture modulaire — `integrations/` +
  `services/` — permet de les ajouter).
