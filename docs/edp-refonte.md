# Refonte du frontend sur la base d'Ecole Directe Plus

Ce document décrit le plan de la refonte de `apps/web` à partir de l'interface d'**Ecole Directe Plus**
(EDP, <https://github.com/Magic-Fish-Labs/Ecole-Directe-Plus>, licence MIT, Copyright (c) 2024 Magic-Fish),
commit repris : `a7ac7907ab7ac48593a646de119440ed536e9a65` (10 septembre 2026, version 0.5.0).

L'application reste **Panel** : le nom, le logo et les textes d'EDP qui présentent l'appli comme « Ecole Directe
Plus » sont remplacés. Le design (mise en page, header, animations, thèmes, polices, version mobile) est conservé.

## 1. État des lieux

### EDP

- Une SPA React 18 + Vite (JSX), routeur `createBrowserRouter`, état global dans `src/App.jsx` (3 000 lignes) exposé
  par `AppContext` (`useUserData`, `useUserSettings`, `fetchHomeworks`, `actualDisplayTheme`, `isTabletLayout`…).
- Toutes les données sont lues **depuis le navigateur** sur `api.ecoledirecte.com` (d'où l'extension « EDP
  Unblock »), le jeton est gardé en `localStorage`, les identifiants chiffrés avec `crypto-js` (« rester connecté »).
- Les composants reçoivent les réponses **brutes** d'École Directe, puis `App.jsx` les « trie » (`sortGrades`,
  `sortNextHomeworks`, `sortDayHomeworks`, `sortMessages`, `sortSchoolLife`…) dans `userData`.

Appels École Directe recensés dans `src/App.jsx` :

| Fonction EDP                                                                                     | Appel École Directe                                                                     |
| ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `setupGtkToken`, `fetchLogin`                                                                    | `login.awp?gtk=1`, `login.awp`                                                          |
| `fetchA2F`                                                                                       | `connexion/doubleauth.awp?verbe=get\|post`                                              |
| `fetchUserTimeline`                                                                              | `eleves/{id}/timeline.awp`                                                              |
| `fetchTimetable`                                                                                 | `E/{id}/emploidutemps.awp` + `Eleves/{id}/cahierdetexte.awp` (enrichissement)           |
| `fetchTimetableCoursework`                                                                       | `Eleves/{id}/cahierdetexte/{date}.awp`                                                  |
| `fetchUserGrades`                                                                                | `eleves/{id}/notes.awp`                                                                 |
| `fetchHomeworks(Sequentially)`                                                                   | `Eleves/{id}/cahierdetexte.awp` et `…/cahierdetexte/{date}.awp`                         |
| `fetchHomeworksDone`                                                                             | `Eleves/{id}/cahierdetexte.awp?verbe=put`                                               |
| `fetchMessages`                                                                                  | `{eleves/{id}\|familles/{id}}/messages.awp?typeRecuperation=…&idClasseur=…`             |
| `fetchMessageContent`                                                                            | `…/messages/{id}.awp?mode=destinataire\|expediteur`                                     |
| `fetchMessageMarkAsUnread`, `archiveMessage`, `unarchiveMessage`, `moveMessage`, `deleteMessage` | `…/messages.awp?verbe=put` (actions)                                                    |
| `createFolder`, `renameFolder`, `deleteFolder` (+ `createFolderStorage`)                         | `messagerie/classeurs.awp?verbe=post`, `messagerie/classeur/{id}.awp?verbe=put\|delete` |
| `fetchSchoolLife`                                                                                | `eleves/{id}/viescolaire.awp`                                                           |
| `fetchAdministrativeDocuments`                                                                   | `{eleves\|famille}Documents.awp?archive=…`                                              |
| `fetchFile`                                                                                      | `telechargement.awp?fichierId=…&leTypeDeFichier=…`                                      |

Autres sorties réseau d'EDP : webhooks Discord (feedback, statistiques), serveur `server/` (mails, cache),
`unblock.ecole-directe.plus`, `cdn.jsdelivr.net` (confettis), Google Fonts, images `i.ibb.co`/`freepik`.

### Panel (avant refonte)

- `apps/web/src/pages/*.tsx` (Today, Week, Tasks, Mail, Notes, Settings, Admin, Login, Invite, Setup), `ui.tsx`,
  `styles.css`, `components/{EdForm,Security,TimeRules}.tsx` ; une première reprise partielle d'EDP
  (Grades, quelques composants génériques, tokens CSS) dans `src/vendor/edp` et `src/edp`.
- Backend : `/api/ecoledirecte/{link,link/mfa,status,student,sync,grades,timetable}` ; les devoirs et notes sont
  importés en base par la synchro (`tasks` source `ecoledirecte`, `ed_grades`).

## 2. Architecture cible

```
apps/web/src/
  vendor/edp/           copie d'EDP (JSX, licence MIT) : components/, utils/, App.jsx (contexte seul), App.css
    LICENSE.md          licence MIT d'origine (Copyright (c) 2024 Magic-Fish)
    NOTICE.md           origine, commit repris, liste des modifications
  edp/                  code Panel (TypeScript) qui « fait tourner » EDP
    data.ts             couche de données unique : nos endpoints /api/ecoledirecte/* → formes attendues par EDP
    adapter.ts          conversions (notes stockées → JSON École Directe, périodes réelles…)
    EdpProvider.tsx     remplace l'état de App.jsx : AppContext, réglages (localStorage + try/catch), thème
    sorters.js (vendor) fonctions de tri d'EDP extraites de App.jsx (sortGrades, sortNextHomeworks…)
  panel/                pages et composants propres au panel, dans le style EDP (TypeScript)
  App.tsx, main.tsx     routeur et point d'entrée
```

### Règle : aucun appel direct à École Directe

Le navigateur n'appelle que `/api/*` (même origine). `src/edp/data.ts` est le seul module qui parle à
`/api/ecoledirecte/*` ; il renvoie aux composants d'EDP exactement les structures qu'ils attendaient
(`File` téléchargeable, `sortedHomeworks`, `sortedMessages`…). Le jeton École Directe reste côté serveur
(chiffré en D1) et passe par le relais `deploy/ed-proxy` (`ED_API_BASE` + `ED_RELAY_KEY`).

Supprimé de la copie d'EDP : `localStorage` du jeton, des comptes et des identifiants, `crypto-js`, « rester
connecté », `uuid`, `js-sha256`, EDP Unblock, webhooks, PatchNotes/WelcomePopUp/Policy d'EDP, StoreCallToAction,
confettis distants, Canardman (mascotte, remplacée par des illustrations neutres), logos EDP.

### Endpoints backend ajoutés (`/api/ecoledirecte/*`)

Un endpoint explicite par fonctionnalité, requêtes validées par zod (`packages/shared/src/ecoledirecte.ts`),
isolation par `user_id` (le compte École Directe est lu depuis l'identité de la session), rate limiting
(`ed:api:{userId}`), jeton renouvelé à chaque réponse, jeton expiré → `409 reauth_required` (le frontend
affiche la feuille de reconnexion d'EDP, `LoginBottomSheet`). Pas de proxy générique.

| Méthode               | Chemin                                                                                               | École Directe                                                      |
| --------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| GET                   | `/timeline`                                                                                          | `timeline.awp`                                                     |
| GET                   | `/notes`                                                                                             | `notes.awp` (périodes, notes, paramétrage)                         |
| GET                   | `/homework` et `/homework/:date`                                                                     | `cahierdetexte.awp`, `cahierdetexte/{date}.awp`                    |
| PUT                   | `/homework/done`                                                                                     | `cahierdetexte.awp?verbe=put` (+ mise à jour des tâches importées) |
| GET                   | `/timetable/courses?start&end`                                                                       | `emploidutemps.awp` (cours au format EDP)                          |
| GET                   | `/messages?folder&classeur`                                                                          | `messages.awp`                                                     |
| GET                   | `/messages/:id?mode`                                                                                 | `messages/{id}.awp`                                                |
| POST                  | `/messages/unread`, `/messages/archive`, `/messages/unarchive`, `/messages/move`, `/messages/delete` | `messages.awp?verbe=put`                                           |
| GET                   | `/messages/recipients`                                                                               | `messagerie/contacts/{professeurs,personnels}.awp`                 |
| POST                  | `/messages/send`                                                                                     | `messages.awp?verbe=post`                                          |
| POST / PATCH / DELETE | `/folders`, `/folders/:id`                                                                           | `messagerie/classeurs.awp`, `messagerie/classeur/{id}.awp`         |
| GET                   | `/schoollife`                                                                                        | `viescolaire.awp`                                                  |
| GET                   | `/documents?year`                                                                                    | `elevesDocuments.awp` / `familleDocuments.awp`                     |
| GET                   | `/files/:type/:id?idDevoir`                                                                          | `telechargement.awp` (réponse relayée **en streaming**)            |

Les endpoints existants (`link`, `status`, `student`, `sync`, `grades`, `timetable`) sont conservés tels quels.

## 3. Pages

| Page EDP                          | Route Panel                                    | Contenu                                                                                                                                         |
| --------------------------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Login, A2FLogin, LoginBottomSheet | `/login`                                       | Formulaire EDP ; 3 méthodes : identifiant Panel (+ TOTP), École Directe (+ QCM via `A2FLogin`), Google (masqué si désactivé)                    |
| — (style EDP)                     | `/invite/:token`, `/setup`                     | Même mise en page que le login                                                                                                                  |
| Header, AccountSelector           | toutes les pages `/app/:userId/*`              | Navigation EDP (sans « Emploi du temps ») + Agenda, Gmail, Admin ; sélecteur d'élève (`PUT /api/ecoledirecte/student`)                          |
| Dashboard, LastGrades             | `/app/:userId/dashboard`                       | Dashboard EDP + agenda du jour, créneaux libres, tâches prioritaires, mails non lus (`/api/dashboard/today`, `/today/slots`)                    |
| Grades                            | `/app/:userId/grades`                          | Grades d'EDP (simulation, graphiques, points forts, streak), vraies périodes (`/notes`)                                                         |
| Homeworks                         | `/app/:userId/homeworks` (`/tasks` y redirige) | Cahier de texte EDP, devoirs et tâches du panel mêlés (sans doublon) + planification → Google Calendar                                          |
| Timetable                         | `/app/:userId/agenda`                          | Agenda : EDT EDP (couche Cours) + Google Calendar, créneaux libres, tâches (`/api/dashboard/week`, `/week/slots`), couches masquables           |
| Messaging                         | `/app/:userId/messaging`, `/app/:userId/gmail` | Messagerie EDP + page « Gmail » (libellés, conversations, synchro directe, mail → tâche, envoi si `gmail.send`, modification si `gmail.modify`) |
| Settings                          | `/app/:userId/settings`                        | Réglages EDP + temps libre, connexions Google/École Directe/Gmail, sécurité                                                                     |
| Account                           | `/app/:userId/account`                         | Compte EDP (vie scolaire, documents) + méthodes de connexion + mention de licence                                                               |
| —                                 | `/app/:userId/admin`                           | Admin refaite avec Window, Tabs, Button, PopUp, Tooltip d'EDP                                                                                   |

L'entrée « Emploi du temps » d'EDP faisait doublon avec l'Agenda (même composant Timetable) : elle est retirée du
header, `/app/:userId/timetable` redirige vers `/app/:userId/agenda` et Ctrl + Alt + 4 ouvre l'Agenda. Couches par
défaut : cours, agenda Google et tâches planifiées ; les créneaux libres (cours, agenda Google et réglages) sont
masqués par défaut quand un compte scolaire est rattaché.

### Fusion devoirs / tâches

Mise à jour (voir [`travail-progress.md`](./travail-progress.md)) : il n'y a plus de fenêtre « Tâches » ni de page
`/tasks` (qui redirige vers le Cahier de texte).

- Les tâches du panel sont converties en « devoirs » EDP (`src/edp/tasks-adapter.ts`) et fusionnées dans
  `sortedHomeworks` par `EdpProvider` : même carte, même regroupement par jour, même calendrier. Elles se
  distinguent par leur titre, la mention « par Perso » et un badge de priorité.
- La synchronisation ne copie plus les devoirs en tâches. « Planifier » sur un devoir crée à la demande une tâche
  dérivée (source `ecoledirecte`, `sourceRef = {élève}:{idDevoir}`), jamais affichée : c'est le devoir qui fait
  office de carte. « Effectué » met à jour École Directe et cette tâche.
- Une tâche peut être liée à un devoir (« Tâche liée ») : elle s'affiche juste après lui.

### Fonctionnalités désactivées

`GET /api/auth/config`, `/api/ecoledirecte/status` et `/api/google/status` pilotent l'affichage : sans École
Directe rattaché, les pages Notes / Cahier de texte / Messagerie ÉD affichent un message clair avec un lien
vers les réglages (les onglets panel restent disponibles, l'Agenda sans la couche Cours) ; sans Google, l'onglet Gmail, la couche Calendar et
le bouton Google sont masqués ; sans relais (`ED_RELAY_KEY`/`ED_API_BASE` vides), l'erreur du backend est affichée
telle quelle.

## 4. Vérification

- Serveur d'API factice (`apps/web/scripts/mock-api.mjs`) avec des données École Directe, Google et Gmail
  réalistes ; Vite en mode dev le relaie sur `/api`.
- Captures Playwright de chaque page à 1280 px et 390 px, thème clair et sombre.
- Tests Vitest : `src/edp/data.ts`, adaptateurs, test « aucun domaine externe » (pas d'URL absolue externe dans
  `apps/web/src`, hors liens `<a>` de crédit).

## 5. Ordre de travail

1. Ce plan.
2. Copie d'EDP (licence, NOTICE), nettoyage, couche de données.
3. Endpoints backend + tests.
4. Login, Invite, Setup, Header.
5. Dashboard, Grades, Homeworks + tâches, Timetable + Calendar, Messaging + Gmail.
6. Settings, Account, Admin.
7. Suppression de l'ancien code, vérification visuelle, tests.
8. README, pull request.
