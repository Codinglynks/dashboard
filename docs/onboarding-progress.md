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

Sous-étape 4 : l'assistant (porte dans `AppShell`, cadre `.login-box`, étapes 1 à 5 et 7, reprise, détection
automatique, accessibilité du focus et `aria-live`), puis export de `TotpPanel`.
