# Développement

[← Accueil du wiki](Home.md)

> **Lire d'abord [`AGENTS.md`](../../AGENTS.md).** Ses règles s'appliquent à toute modification.

## Démarrer sans aucun compte externe

L'API factice suffit pour travailler sur l'interface.

```bash
pnpm install
node apps/web/scripts/mock-api.mjs       # terminal 1 : http://localhost:8787
pnpm --filter @panel/web run dev         # terminal 2 : http://localhost:5173
```

| Compte                  | Usage                                  |
| ----------------------- | -------------------------------------- |
| `demo`                  | Compte complet (tout mot de passe)     |
| `nouveau`               | Compte neuf, assistant en cours        |
| `totp`                  | Double authentification, code `123456` |
| `eleve` (École Directe) | Connexion directe                      |
| `qcm` (École Directe)   | Connexion avec QCM, réponse « Mars »   |

Quelques variables utiles, à placer avant `node` :

| Variable                | Effet                            |
| ----------------------- | -------------------------------- |
| `MOCK_LOGGED_IN=0`      | Démarrer déconnecté              |
| `MOCK_GOOGLE=0`         | Sans Google                      |
| `MOCK_ED=0`             | Sans École Directe               |
| `MOCK_PRONOTE_LINKED=1` | Pronote déjà rattaché            |
| `MOCK_BOOTSTRAP=1`      | Première installation            |
| `MOCK_ANNOUNCEMENTS=0`  | Sans annonce                     |
| `MOCK_RELEASE=1`        | Nouvelle version à annoncer      |
| `MOCK_PUSH=fail`        | Échec de la notification d'essai |

Liste complète :
[README § 8](../../README.md#développer-sans-cloudflare-google-ni-école-directe).

## Démarrer avec la vraie API

```bash
cd apps/api
cp .dev.vars.example .dev.vars           # renseigner ENCRYPTION_KEY et APP_URL=http://localhost:5173
pnpm run db:migrate:local
pnpm run dev                             # http://localhost:8787
```

Lancer ensuite le frontend comme ci-dessus. Le code du premier administrateur s'affiche dans le terminal de l'API.

## Vérifier

| Commande                              | Rôle                                                |
| ------------------------------------- | --------------------------------------------------- |
| `pnpm run check`                      | Tout : format, lint, règle EDP, types, tests        |
| `pnpm run format`                     | Mettre en forme                                     |
| `pnpm run lint:edp`                   | Aucune valeur visuelle en dur ajoutée dans `panel/` |
| `pnpm --filter @panel/api run test`   | Tests de l'API seule                                |
| `node apps/web/scripts/e2e-flows.mjs` | Parcours complets dans un navigateur                |

`e2e-flows.mjs` demande Playwright, Vite et une API factice fraîchement lancée avec `MOCK_ANNOUNCEMENTS=0`.

La CI rejoue le format, le lint, les types, les tests et les builds. Elle **ne lance ni `lint:edp` ni les parcours e2e** : à
faire avant de pousser.

## Règles essentielles

1. **Interface 100 % native Ecole Directe Plus** : composants importés depuis `edp/components.ts`, variables CSS existantes.
2. **Mobile réellement utilisable** : vérifier à 375, 390, 768 et 1 440 px, en thèmes clair et sombre.
3. **Ne pas modifier `vendor/edp`**, sauf en dernier recours, documenté dans `NOTICE.md`.
4. **Aucune ressource externe** dans l'interface.

## Où placer son code ?

| Besoin                       | Emplacement                                        |
| ---------------------------- | -------------------------------------------------- |
| Page ou composant            | `apps/web/src/panel/`                              |
| Adapter des données pour EDP | `apps/web/src/edp/`                                |
| Route d'API                  | `apps/api/src/routes/`, montée dans `src/index.ts` |
| Logique métier               | `apps/api/src/services/`                           |
| Appel à un service externe   | `apps/api/src/integrations/`                       |
| Schéma ou type commun        | `packages/shared/src/`                             |

Une nouvelle route demande aussi son équivalent dans `mock-api.mjs`, et une ligne dans la page [API](API.md).
