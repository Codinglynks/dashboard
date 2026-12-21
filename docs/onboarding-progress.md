# Onboarding au premier login : suivi

Objectif : guider un nouvel utilisateur (premier administrateur ou invité) pour configurer Panel, dans le style natif
EDP : bienvenue, École Directe, Google, préférences, sécurité, mini-tour, fin. L'état est stocké côté API.

En cas de reprise : relire ce fichier et `git log`, puis reprendre à « Prochaine action ».
Plan complet validé : voir la section « Parcours validé » ci-dessous.

## Parcours validé

Sept étapes, dans cet ordre : `welcome`, `ed`, `google`, `preferences`, `security`, `tour`, `done`. Chaque étape est
passable, « Précédent » fonctionne, une étape déjà satisfaite (ED lié, Google connecté, TOTP actif) s'affiche comme
faite. Les étapes sans objet sont retirées (ED sans serveur, Google non configuré, Sécurité sans mot de passe).

- **Affichage** : page plein écran façon `.login-box` rendue par `AppShell` à la place de la coquille tant que
  `user.onboarding.status === 'pending'` (pas de route dédiée : reprise et retour de Google gratuits). Le mini-tour
  masque l'assistant et pose des bulles sur la vraie interface.
- **État** : colonnes sur `users` (migration `0005_onboarding.sql`) : `onboarding_status`
  (`idle | pending | completed | dismissed`), `onboarding_step`, `onboarding_skipped` (JSON), dates, `home_page`.
- **Comptes existants** : les lignes existantes valent `idle`, l'assistant ne s'ouvre jamais de lui-même ; on le lance
  depuis les Paramètres (« Revoir la présentation »). Aucun `UPDATE` de rattrapage. Les nouveaux comptes sont créés en
  `pending` (invitation, premier administrateur).
- **Densité** : par appareil (`localStorage`, clé `displayDensity`), comme le thème d'EDP. **Page d'accueil** :
  par compte (`users.home_page`, dans la session).
- **Admin** : bouton « Réinitialiser la présentation » par compte (`POST /api/admin/users/:id/onboarding/reset`,
  entrée `onboarding_reset` dans l'audit).

## Décisions

- Source de vérité des transitions : `reduceOnboarding` (`packages/shared/src/onboarding.ts`), appliquée par l'API,
  reprise côté web pour l'affichage optimiste. Actions : `goto`, `advance`, `skip`, `complete`, `dismiss`, `restart`.
  Hors statut `pending`, seules les relances agissent : un onglet resté ouvert ne rouvre pas un assistant terminé.
- `dismissed` (quitté) est distinct de `completed` (étape Fin validée).
- Aucune modification de `vendor/edp`. Les points d'extension côté Panel : export de `TotpPanel`, `data-tour` dans
  `HomeworksPage` / `TimetablePage` / `taskFooter`, garde de `panel/shortcuts.ts`.
- Pas de test de composants (ni testing-library ni jsdom ajoutés) : logique pure testée, UI couverte par l'e2e.

## Sous-étapes

| #   | Sous-étape                                                                    | État    |
| --- | ----------------------------------------------------------------------------- | ------- |
| 1   | Suivi + shared (types, schémas, `reduceOnboarding`, étapes visibles) + tests  | fait    |
| 2   | Migration `0005` + API (session, `/api/onboarding`, préférences, reset admin) | à faire |
| 3   | Web : session, densité, page d'accueil, Paramètres, Administration            | à faire |
| 4   | Assistant : cadre, étapes, reprise, détection automatique                     | à faire |
| 5   | Mini-tour et garde des raccourcis                                             | à faire |
| 6   | Mock API (états par utilisateur) + e2e                                        | à faire |
| 7   | Vérification visuelle, accessibilité, bilan, README                           | à faire |

## Journal

- **1. Shared** : `packages/shared/src/onboarding.ts` (étapes, statuts, `OnboardingState`, schéma des actions,
  `reduceOnboarding`, `visibleSteps`, `resolveStep`, `nextStep`, `prevStep`, `stepStatus`, pages d'accueil) et
  `test/onboarding.test.ts`. `SessionUser` n'est pas encore étendu : cela vient avec l'API (sous-étape 2).

- **2. Migration et API** : `0005_onboarding.sql` (six colonnes sur `users`, `idle` par défaut). `db/onboarding.ts`
  (lecture tolérante des lignes, `saveOnboarding`). `resolveSession` lit les colonnes dans la jointure existante :
  aucune requête de plus. `GET /api/auth/session` renvoie `user.onboarding` et `user.homePage`. Nouveaux comptes
  en `pending` dans `insertUserStatement` et dans le SQL du premier administrateur. `routes/onboarding.ts` :
  `GET` et `PATCH /api/onboarding` (corps = action, `reduceOnboarding`, journal `onboarding_*`). `PATCH
/api/account/preferences` (page d'accueil). `POST /api/admin/users/:id/onboarding/reset` (audit
  `onboarding_reset`, 409 si compte désactivé) et `onboardingStatus` dans `GET /api/admin/users`. `AccountInfo.user`
  devient `AccountUser` (sans les champs de session). 17 tests (`onboarding.test.ts`, `migrations.test.ts`),
  api 181 / 181.

- **3. Web (plomberie)** : `session.tsx` gagne `updateUser(patch)`. Densité : `edp/density.ts` (compact 0.9, normal 1,
  large 1.12), clé `displayDensity` dans `SETTING_DEFAULTS` / `SETTING_META`, `applyDocumentSettings` pose
  `--ui-density` (retirée en normal). Page d'accueil : `panel/homePage.ts` (libellés, `effectiveHomePage`),
  `HomeRedirect` à l'index de `/app/:userId`, redirection d'`AppShell` (`/app`, `/app/N`) vers la page choisie, avec
  repli sur le tableau de bord. `useOnboardingActions` (mise à jour optimiste avec `reduceOnboarding`, retour arrière
  sur erreur). Section « Présentation et préférences » des Paramètres (`PresentationSection`, ancre `#presentation`) :
  densité, page d'accueil, « Revoir la présentation » (le bouton du tour viendra avec le tour). Administration : pastille
  d'état et bouton « Réinitialiser la présentation » (confirmation, comptes actifs autres que le sien). L'invitation
  redirige vers `/app`. 5 tests (`onboarding-preferences.test.ts`), web 56 / 56.

- **4. Assistant** : `panel/onboarding/` : `OnboardingGate` (dans `AppShell`, remplace la coquille tant que le statut
  est `pending` et qu'aucune visite ne tourne), `OnboardingWizard` (étape résolue par `resolveStep`, `advance` /
  `skip` / `goto` / `complete` / `dismiss` envoyés par `useOnboardingActions`, focus sur le `h1` à chaque étape,
  région `aria-live`, liste de progression `aria-current="step"`, boutons collés en bas du cadre), `OnboardingFrame`
  (markup de `Login` d'EDP : le composant lui-même rend un `<Outlet />` qui afficherait la page courante),
  `OnboardingSteps` (Bienvenue, École Directe avec `EdLinkForm`, Google Agenda et Gmail, Préférences avec
  `DisplayThemeController` / densité / page d'accueil, Sécurité avec `TotpPanel` exporté, Visite guidée, Terminé),
  `recap.ts` (récapitulatif pur, testé), `TourContext` (point d'accès de la visite, par défaut indisponible).
  Retour de Google : la porte réaffiche l'étape Google et recharge le statut. L'invitation arrive sur l'assistant.
  « Passer » existe pour École Directe, Google, Sécurité et la visite ; Bienvenue, Préférences et Terminé n'ont rien
  d'obligatoire (« Suivant »), et « Quitter la présentation » est toujours là. API factice : états par utilisateur
  (`u-admin` existant `idle`, `u-new` neuf, `u-invite` créé par l'invitation), routes `/api/onboarding`,
  `/api/account/preferences`, reset admin ; `MOCK_USER=u-new` connecte d'office un profil. Parcours vérifié à
  1440×900 sombre et 375×812 clair (DPR 2). `recap.test.ts` : 4 tests, web 60 / 60.

- **5. Mini-tour** : `tour-steps.ts` (logique pure : 5 étapes, ancres, page à afficher, touches), `Tour.tsx`
  (`TourProvider` autour de la porte, surcouche : halo `box-shadow` suivant la cible à chaque image, bulle
  `role="dialog"` non modale posée avec `@floating-ui/react`, focus sur la bulle, `aria-live`, Échap quitte, ← et →
  changent de bulle, bulle centrée quand la cible est absente), `tour.css`. Étapes : entrée « Cahier de texte »
  (`nav … #homeworks a`, jamais `#homeworks` seul), `[data-tour="new-task"]` (copie visible), première tâche ou
  `#notebook`, `[data-tour="suggest-slots"]`, raccourcis (`KeyboardKey`). `data-tour` posé dans `HomeworksPage` et
  `TimetablePage` (fichiers du panel). `panel/shortcuts.ts` ignore les combinaisons tant que `body[data-panel-tour]`
  est posé. Lancée par l'assistant (retour à l'étape suivante, « passée » si interrompue) ou par « Revoir le tour »
  des Paramètres (aucune écriture en base, retour au chemin d'origine). Vérifié en navigateur : les cinq bulles,
  la navigation entre pages, Échap, le retour à l'assistant. 10 tests (`onboarding-tour.test.ts`), web 70 / 70.

- **6. e2e** : `scripts/e2e-flows.mjs` couvre : parcours complet d'un compte neuf (focus sur le titre, `aria-live`,
  ED avec QCM, Google Agenda puis Gmail avec retour sur l'étape Google, densité en direct, thème, page d'accueil,
  TOTP, cinq bulles au clavier, récapitulatif tout connecté, arrivée sur la page d'accueil choisie, état serveur
  `completed`) ; relance depuis les Paramètres (ED déjà lié détecté, reprise après rechargement, « Précédent »,
  « Quitter la présentation » → `dismissed`) ; tout passer par un compte invité (reprise après rechargement,
  étapes passées côté serveur, quatre liens vers les Paramètres) ; Échap ferme la visite, aucun raccourci pendant
  la visite, compte existant jamais forcé et tour seul sans écriture ; réinitialisation par un administrateur (la
  personne voit l'assistant). 22 étapes sur 22, aucune requête externe ni erreur de page. Défaut trouvé et
  corrigé : la liste « Page d'accueil » passait sous la barre de boutons collée en bas du cadre. `mock-api.mjs` :
  connexion `sam` ajoutée.

- **7. Vérification visuelle et bilan** : `scripts/onboarding-shots.mjs` : 12 séries (6 largeurs × clair et sombre),
  compte neuf (7 étapes + 5 bulles) et compte existant (étapes détectées), 228 captures, aucun débordement horizontal
  ni bouton hors fenêtre. Défauts trouvés et corrigés : liste « Page d'accueil » sous la barre de boutons collée ;
  lignes de connexion Google empilées (`.setting` d'EDP n'est une rangée flex que dans `#settings`) ; halo de la
  visite en retard sur la cible (relu à chaque image, sans transition). README mis à jour.

## Bilan

- **Appliqué** : le parcours validé, tel que décrit plus haut (sept étapes, mini-tour de cinq bulles, relance depuis
  les Paramètres et par un administrateur, état côté API, reprise, détection automatique).
- **Fichiers modifiés par couche**
  - shared : `src/onboarding.ts` (nouveau), `src/auth.ts` (`SessionUser`, `AccountUser`), `src/admin.ts`
    (`AdminUser.onboardingStatus`), `src/index.ts` ; test `onboarding.test.ts`.
  - api : `migrations/0005_onboarding.sql`, `src/db/onboarding.ts`, `src/routes/onboarding.ts`, `src/lib/sessions.ts`,
    `src/types.ts`, `src/db/users.ts`, `src/services/bootstrap.ts`, `src/routes/{auth,account,admin}.ts`, `src/index.ts` ;
    tests `onboarding.test.ts`, `migrations.test.ts`.
  - web : `src/panel/onboarding/*` (nouveau : porte, assistant, cadre, étapes, récapitulatif, visite, CSS),
    `src/edp/density.ts`, `src/edp/EdpProvider.tsx` (densité), `src/edp/components.ts` (4 ré-exports),
    `src/panel/homePage.ts`, `AppShell.tsx` (porte, visite, page d'accueil), `App.tsx`, `session.tsx`,
    `settings/PresentationSection.tsx` (nouveau) et `PanelSettings.tsx` (`TotpPanel` exporté), `pages/AdminPage.tsx`,
    `pages/HomeworksPage.tsx` et `pages/TimetablePage.tsx` (`data-tour`), `shortcuts.ts` (garde), `auth/AccountForms.tsx`
    (redirection de l'invitation) ; scripts `mock-api.mjs`, `e2e-flows.mjs`, `onboarding-shots.mjs` ; tests
    `onboarding-preferences`, `onboarding-recap`, `onboarding-tour`.
  - docs : ce fichier, `README.md`, `.gitignore` (`onboarding-captures/`).
- **Réutilisé d'EDP** : mise en page `#login` / `.login-box` (Login.css), `Button`, `SegmentedControl`,
  `DropDownMenu`, `DisplayThemeController`, `KeyboardKey`, `InfoButton`, `PanelLogo`, `EdLinkForm` avec la popup
  `A2FLogin`, `TotpPanel`, cartes `.task` / `.detailed-task`, pastilles `.panel-status`, `@floating-ui/react`.
  Non réutilisé tel quel : le composant `Login` (il rend un `<Outlet />`), `PanelModal` (pas de rôle de dialogue ni de
  focus géré), `ToggleSwitch` (pas accessible au clavier). **`vendor/edp` n'est pas modifié.**
- **Comptes existants** : la migration ne touche aucune ligne ; elles valent `idle` (« jamais proposé ») et
  l'assistant ne s'ouvre pas de force. Ils le lancent depuis Paramètres → « Présentation et préférences », ou un
  administrateur le leur relance.
- **Choix faits sans te demander** : `dismissed` distinct de `completed` ; densité 0.9 / 1 / 1.12 ; étapes sans objet
  retirées ; Gmail « envoi » reste dans les Paramètres ; bouton admin absent de son propre compte ; pas de test de
  composants (aucune dépendance de test ajoutée) ; « Passer » seulement sur École Directe, Google, Sécurité et la
  visite (Bienvenue, Préférences et Terminé n'ont rien d'obligatoire), « Quitter la présentation » partout ; une
  seule fenêtre de visite par page (le halo suit la cible à chaque image) ; vouvoiement, comme le reste de l'application.
- **Limites connues** : le retour de Google ne passe pas par un `returnTo` (la porte réaffiche l'étape atteinte) ; sur
  tablette et mobile la bulle peut recouvrir une partie de la zone décrite (elle se place au-dessus ou au-dessous de
  la cible selon la place) ; la visite navigue (Cahier de texte, Agenda) puis revient au chemin d'origine ; le test
  e2e doit être lancé sur une API factice fraîche.
- **Vérifications** : `pnpm lint`, `pnpm typecheck`, `pnpm -r test` (shared 28, web 70, api 181), `prettier --check .`,
  `e2e-flows.mjs` (22 étapes sur 22), `onboarding-shots.mjs` (aucun débordement).

## Migration à appliquer (non appliquée en production)

`apps/api/migrations/0005_onboarding.sql` : ajoute six colonnes à `users`, aucune donnée n'est modifiée ni supprimée,
tous les comptes existants valent `idle` (pas d'assistant forcé). Commande, à lancer par toi :

```
pnpm --filter @panel/api run db:migrate:remote      # wrangler d1 migrations apply DB --remote
```

Vérification avant : `wrangler d1 migrations list DB --remote` (doit proposer `0005`, et `0003` / `0004` si elles
ne sont pas encore appliquées : elles passent d'abord). Vérification après :
`wrangler d1 execute DB --remote --command "SELECT onboarding_status, COUNT(*) FROM users GROUP BY 1"` doit montrer
uniquement `idle`. Déployer l'API après la migration (l'ancien code ignore les nouvelles colonnes).

## Prochaine action

Aucune : chantier terminé. Reste à appliquer la migration `0005` en production (voir ci-dessous).

- **Pronote** : l'étape `ed` propose aussi Pronote (choix École Directe / Pronote), voir
  [`pronote-progress.md`](pronote-progress.md#onboarding).
