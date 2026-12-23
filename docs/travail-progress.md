# Tâches dans le Cahier de textes d'EDP : suivi

Objectif : les tâches du panel apparaissent dans le Cahier de textes natif d'EDP (devoirs à venir, calendrier, notebook
par jour), mélangées aux devoirs, comme si EDP avait toujours eu cette fonctionnalité. La page Tâches disparaît.

En cas de reprise : relire ce fichier et `git log`, puis reprendre à « Prochaine action ».

## Option retenue : A+ (injection par l'adapter + 4 points d'extension vendor)

- Les tâches sont converties au format « devoir EDP » (`edp/tasks-adapter.ts`) et fusionnées dans
  `sortedHomeworks` par `EdpProvider` (lecture). L'écriture retire les tâches avant de stocker les données ED.
- « Fait » : `fetchHomeworksDone` sépare les ids négatifs (tâches, envoyés à `/api/tasks`) et positifs (devoirs ED).
- Vendor : 4 points d'extension minimes, commentés « Panel : » et listés dans `vendor/edp/NOTICE.md` (badge,
  pied de carte, en-tête du Cahier ; aucune modification de vendor pour le cas sans École Directe).

### Pourquoi pas les autres options

- **A stricte** (vendor intact) : pas de place pour un badge, Modifier/Supprimer, « Nouvelle tâche », « Tâche liée ».
- **B** (copie du Cahier dans `edp/`) : fork d'environ 1 000 lignes à maintenir à la main, logique dupliquée.
- **C** (vendor modifié en profondeur) : vendor appellerait `/api/tasks`, contraire à la règle « `edp/` seule couche
  de données », et chaque mise à jour d'EDP produirait des conflits.

## Analyse (étape 1)

- **Données** : `Homeworks`, `Notebook`, `Calendar`, `Task`, `DetailedTask`, `Interrogation` lisent
  `useUserData('sortedHomeworks')`, de forme `{ 'AAAA-MM-JJ': Item[] }`. Liste à venir (`sortNextHomeworks`) :
  `id, type, subjectCode, subject, addDate, isInterrogation, isDone`. Jour (`sortDayHomeworks`) : en plus `teacher`,
  `content` (HTML en base64), `files`, `sessionContent`, `sessionContentFiles`. `upcomingAssignments` (contrôles)
  désigne les items par leur **index** dans la journée.
- **Actions** : « fait » mute l'item, appelle `userHomeworks.set(...)` puis `fetchHomeworksDone`, qui envoie vers
  `PUT /api/ecoledirecte/homework/done`. « Planifier » passe par `planHomework` (contexte). Les liens `#jour;id;s` et
  `#jour;id;f` sont gérés par `Homeworks.jsx`.
- **Contraintes** :
  - `DetailedTask` ne rend la vue complète que si `content` est non vide.
  - `DetailedTask` compare `parseInt(hash)` à `task.id`, d'où des ids numériques (négatifs et stables pour les tâches).
  - `Notebook` ne charge un jour que si son premier item n'a pas de contenu, d'où les tâches placées après les devoirs.
- **Synchro** : `persistEdImport` copiait chaque devoir en tâche `source = 'ecoledirecte'`
  (`sourceRef = {élève}:{idDevoir}`), ce qui créait des doublons potentiels avec les devoirs natifs.

## Décisions

- La carte affiche le **titre** de la tâche en h4 (choix de l'utilisatrice). La ligne de détail donne
  « Donné le … par Perso ».
- Une tâche **sans échéance** apparaît aujourd'hui tant qu'elle est ouverte, puis le jour où elle a été faite.
- Badge de priorité (cotes d'`.interrogation-alert`) : « urgent » et « prioritaire » seulement.
- La synchro n'importe plus les devoirs en tâches. Une **tâche dérivée** (source `ecoledirecte`) n'est créée qu'à la
  demande, par « Planifier » sur un devoir. Elle reste cachée dans le Cahier, où c'est le devoir qui fait office de
  carte.
- **Toutes** les tâches ED déjà importées sont supprimées par la migration `0004` (choix de l'utilisatrice). Les
  événements Google Calendar déjà créés restent dans l'agenda Google.
- Une tâche liée à un devoir (`linkedRef`, `linkedDate`, `linkedSubject`) apparaît le jour du devoir, juste après lui.
- Depuis le plan de révision ([roadmap](roadmap.md#plan-de-révision-avant-un-contrôle)), « Réviser » ne crée plus une tâche
  liée mais ouvre `panel/revision/RevisionPopUp.tsx`. Une séance est une tâche (`planId`) affichée le jour où elle a lieu.
- Les suggestions de créneaux passent dans l'Agenda.

## Sous-étapes

| #   | Sous-étape                                                     | État                               |
| --- | -------------------------------------------------------------- | ---------------------------------- |
| 1   | Analyse, option, ce fichier                                    | fait                               |
| 2   | Shared + API (champs liés, tâche dérivée, synchro sans tâches) | fait                               |
| 3   | Migration de nettoyage des devoirs importés                    | fait (non appliquée en production) |
| 4   | Adapter web (conversion, fusion, routage) + tests              | fait                               |
| 5   | Provider, actions, points d'extension vendor                   | fait                               |
| 6   | Cahier de textes (bouton Nouvelle tâche, badge, CSS)           | fait                               |
| 7   | Navigation (Tâches retirée, redirections, raccourcis)          | fait                               |
| 8   | API factice et parcours e2e                                    | fait                               |
| 9   | Vérification visuelle et bilan                                 | fait                               |

## Journal

- **2. Shared + API** : `Task` reçoit `completedAt`, `linkedRef`, `linkedDate`, `linkedSubject` ; schémas
  `taskInputSchema` (champs `linked*`) et `derivedTaskSchema` ; helper `homeworkRef`. Migration `0003_task_links.sql`.
  `POST /api/ecoledirecte/homework/:id/task` crée ou renvoie la tâche dérivée (`upsertDerivedTask`, sans appel à
  École Directe). `persistEdImport` n'écrit plus de tâches (la synchro serveur et le cron gardent les notes) ;
  `upsertImportedTaskStatement` est supprimé. `TodayView.homework` est retiré (inutilisé par le web).

- **3. Nettoyage** : `0004_drop_imported_homework.sql` supprime toutes les tâches `source = 'ecoledirecte'`,
  planifiées ou non. Les tâches manuelles et Gmail sont conservées. Le test `test/migrations.test.ts` rejoue la
  migration sur des données préparées. **Pas appliquée à la base distante** : compter d'abord avec la requête en
  commentaire de la migration, puis `wrangler d1 migrations apply` (appliquer `0003` et `0004` ensemble).

- **4. Adapter web** : `edp/tasks-adapter.ts` (fonctions pures) : `taskToEdpHomework`, `taskNotebookDate`,
  `mergeTasksIntoHomeworks`, `stripPanelItems`, `remapUpcomingAssignments` (une tâche liée décale l'index des
  contrôles lus par `Interrogation`), `routeDone`. Le contenu est échappé deux fois, parce qu'EDP le déséchappe une
  fois avant de l'assainir. `fnv1a` est exporté de `vendor/edp/utils/utils.js` (fonction ajoutée par Panel) pour ne
  pas le dupliquer. `edp/tasks.ts` (API tasks), `edData.derivedTask`. 14 tests dans `test/edp-tasks-adapter.test.ts`.

- **5. Provider et actions** : `EdpProvider` charge les tâches et le fuseau. `useUserData('sortedHomeworks')` lit la
  fusion, mémoïsée sur le magasin ED, les tâches et le fuseau ; l'écriture passe par `stripPanelItems`. Les sorters
  d'EDP et `fetchHomeworks` lisent le magasin brut. `upcomingAssignments` est réindexé. « Effectué » est routé (mise à
  jour optimiste, puis `PATCH /api/tasks/:id`). « Planifier » sur un devoir appelle la tâche dérivée (plus de « sync
  puis recherche »). Une journée qui ne contient que des tâches déclenche le chargement du jour ED. Les actions
  (`openTaskAction`) sont rendues par `panel/tasks/PanelTaskHost.tsx`, monté dans AppShell ; elles marchent donc
  aussi dans le notebook de l'Accueil. Pied de carte : `edp/taskFooter.tsx` (Modifier, Supprimer, Planifier ;
  « Réviser » ou « Tâche liée » sur un devoir). `TaskEditor` gère la tâche liée et la suppression. Patchs vendor 1 et
  2 consignés dans NOTICE. `HomeworksPage` réduit à la page native.

- **6. Cahier de textes** : patch 3 de `Homeworks.jsx` : la page EDP retrouve sa mise en page d'origine (contrôles et
  calendrier, puis le cahier) ; le bouton « Nouvelle tâche » (`Button` d'EDP, compact) est placé à droite de
  l'en-tête, comme l'InfoButton du Calendrier, et en tête du contenu sous 869px. L'échéance proposée est le jour
  sélectionné. Sans École Directe : `isLoggedIn` faux, donc aucun appel ED, et le cahier n'affiche que les tâches
  (vérifié avec `MOCK_ED=0`). CSS (`panel.css`, fin de fichier) : badge « prioritaire » orange (urgent = rouge
  d'`.interrogation-alert`), pied de carte qui passe à la ligne, icônes. Vérifié à 1440 : 4 boutons sur un devoir
  (Contenu de séance, Fichiers, Planifier, Réviser), 3 sur une tâche (Modifier, Supprimer, Planifier).

- **7. Navigation** : entrée « Tâches » retirée d'AppShell. Sans École Directe, l'entrée « Cahier de texte » d'EDP
  (masquée) est remplacée par une entrée du panel au même nom, avec la même icône. `/app/:id/tasks` et `/tasks`
  redirigent vers le Cahier de texte. Raccourcis : Ctrl + Alt + 3 et les flèches suivent `shortcutPages`, qui
  contient `homeworks` dans les deux cas. Le lien de la fenêtre « Tâches prioritaires » de l'Accueil mène au Cahier de
  texte. `TaskWindows.tsx` est supprimé ; les suggestions de créneaux deviennent `SuggestionsPopUp` (bouton
  « Proposer des créneaux » parmi les contrôles de couches de l'Agenda, sans modifier vendor). Le message de
  synchronisation des Paramètres est adapté. README, `edp-refonte.md` et `edp-native-progress.md` sont à jour.

- **8. API factice et e2e** : `mock-api.mjs` : tâches `ed-*` retirées (la synchro n'en crée plus), tâche
  « Réviser le contrôle de physique » liée au contrôle 9103, champs `completedAt` et `linked*`,
  `POST /api/ecoledirecte/homework/:id/task`, `homework` retiré de `/api/dashboard/today`. `e2e-flows.mjs` couvre la
  redirection de l'ancienne page Tâches, mail → tâche visible dans le cahier, création, « effectuée » (aller-retour,
  vérifié en base), modification, suppression, tâche liée (ordre après le devoir, bouton « Réviser »), devoir →
  planification (une seule tâche dérivée, jamais affichée). 18 étapes sur 18 passent.

- **9. Vérification visuelle** : captures du jour contenant le contrôle de physique et sa tâche liée, à 1920×1080,
  1440×900, 1280×800, 768×1024, 375×812 et 960×540 en DPR 2 (Windows à 200 %), en thèmes clair et sombre. Aucun
  défilement horizontal et aucun pied de carte qui déborde. Une tâche a la même carte qu'un devoir (case
  « Effectué », titre en h4, ligne « Donné le … par Perso », contenu, pied de carte) ; seuls le titre, « par Perso »
  et le badge la distinguent. Correctif : un titre long comprimait la case « Effectué » (« EffectuéRéviser… » à 375px).
  La case ne rétrécit plus et le titre passe à la ligne, aligné à droite ; la règle vaut aussi pour les devoirs.

## Bilan

- **Option appliquée** : A+ (adapter + 4 points d'extension vendor documentés dans `vendor/edp/NOTICE.md`).
- **Tâches déjà importées** : la migration `0004_drop_imported_homework.sql` les supprime toutes (planifiées
  comprises). Elle n'est pas appliquée à la base distante : compter d'abord avec la requête en commentaire, puis
  lancer `wrangler d1 migrations apply` (`0003` et `0004`). Les événements Google déjà créés restent dans l'agenda.
- **Pas affiché nativement** : la durée estimée n'apparaît que dans le contenu détaillé ; « Perso » n'apparaît que
  dans la vue détaillée (« par Perso ») ; les tâches n'entrent pas dans « Prochains devoirs surveillés » ; les
  suggestions de créneaux sont dans l'Agenda (bouton « Proposer des créneaux »).
- **Constaté, antérieur au chantier (non corrigé)** : sous 450px, le notebook ne défile pas jusqu'au jour sélectionné
  (`customScrollIntoView` d'EDP ; même comportement au commit `5be357a`). Badges « urgent » (rouge doux
  d'`.interrogation-alert`) et « prioritaire » (rouge d'alerte de `.panel-priority-high`) : teintes proches.
- **Vérifications** : `pnpm lint`, `pnpm typecheck`, `pnpm -r test` (shared 10, web 51, api 164),
  `prettier --check .`, `e2e-flows.mjs` (18/18).

## Prochaine action

Aucune : chantier terminé. Reste à appliquer les migrations `0003` et `0004` en production (voir Bilan).
