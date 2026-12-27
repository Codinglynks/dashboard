# Architecture

[← Accueil du wiki](Home.md)

## Vue d'ensemble

```
Navigateur ──► Worker « panel-web » ──► fichiers de l'application (React)
                      │
                      └─ /api/* ──► Worker « panel-api » ──► base D1
                                          ├──► Google (Calendar, Gmail)
                                          ├──► relais ──► École Directe
                                          └──► Pronote
Tâches planifiées ───────────────► Worker « panel-api »
```

Le navigateur n'appelle que `/api/*`, sur la même origine : ni CORS, ni jeton externe côté client.

| Brique   | Technologies                                           |
| -------- | ------------------------------------------------------ |
| API      | TypeScript, Hono, Cloudflare Workers, D1               |
| Frontend | React, React Router, Vite                              |
| Partagé  | Schémas zod et types, utilisés des deux côtés          |
| Relais   | Node.js sans dépendance, ou Netlify Functions          |
| Tests    | Vitest. Google, École Directe et Pronote sont simulés. |

## Organisation du dépôt

```
apps/api/            API
  src/routes/          routes HTTP, une par domaine
  src/services/        logique métier (créneaux, planification, synchronisations, cache…)
  src/integrations/    clients Google, École Directe et Pronote
  src/db/              accès à la base
  src/lib/             sessions, chiffrement, CSRF, limites, journaux
  migrations/          migrations SQL
apps/web/            frontend
  worker/              relais de /api/* et fichiers statiques
  sw/                  service worker (hors ligne)
  src/vendor/edp/      code d'Ecole Directe Plus, à ne pas modifier
  src/edp/             adaptateurs qui alimentent l'interface d'EDP
  src/panel/           pages et composants propres à Panel
packages/shared/     schémas et types partagés
deploy/ed-proxy/     relais École Directe
status-badge/        badges de déploiement du README
scripts/             contrôle de la règle « interface native EDP »
```

## Principes à connaître

**L'interface d'EDP ne sait pas qu'elle tourne dans Panel.** `EdpProvider.tsx` lui fournit les données au format qu'elle
attend. Les écarts avec EDP sont listés dans
[`NOTICE.md`](../../apps/web/src/vendor/edp/NOTICE.md).

**Une tâche est affichée comme un devoir.** `tasks-adapter.ts` convertit les tâches et les fusionne avec les devoirs. Leurs
identifiants sont négatifs, ce qui permet d'envoyer chaque modification au bon endroit.

**Pronote imite École Directe.** L'API convertit ses données au même format, sous des chemins équivalents. L'interface
change seulement de source.

**Les lectures scolaires passent par un cache chiffré.** Une réponse de moins d'une minute est servie directement. Sinon le
service est appelé ; s'il échoue ou met plus de 1,5 seconde, la dernière copie (7 jours au plus) est affichée et mise à jour
en arrière-plan. Une modification vide le cache.

**Les pages périmées se rechargent seules.** Le Worker web compare la version du client à celle qui est déployée.
L'[application Android](../android.md), native et mise à jour par APK, n'est pas concernée.

## Pour aller plus loin

- [Construction du frontend sur EDP](../edp-refonte.md)
- [Pages natives EDP et écarts volontaires](../edp-native-progress.md)
- [Tâches dans le Cahier de texte](../travail-progress.md)
- [Version mobile](../mobile-progress.md)
- [Assistant de première connexion](../onboarding-progress.md)
- [Pronote](../pronote-progress.md)
- [Échelle de l'interface](../scaling-progress.md)
