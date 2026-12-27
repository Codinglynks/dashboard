# NOTICE — code repris d'Ecole Directe Plus

Ce dossier contient du code d'**Ecole Directe Plus** (EDP), application web libre publiée sous licence MIT :

- Projet : <https://github.com/Magic-Fish-Labs/Ecole-Directe-Plus>
- Licence : MIT, Copyright (c) 2024 Magic-Fish — texte complet dans [`LICENSE.md`](./LICENSE.md)
- Commit repris : `b7c9a5b` (12 décembre 2026, version 0.5.1) ; précédente reprise : `a7ac790` (10 septembre 2026,
  version 0.5.0)

L'application qui l'utilise s'appelle **Panel**. Elle n'est ni Ecole Directe Plus, ni affiliée à ses auteurs,
ni à Aplim (éditeur d'École Directe). L'interface (mise en page, header, animations, thèmes, version mobile)
reprend celle d'EDP ; le nom, le logo et les textes qui présentaient l'application comme « Ecole Directe
Plus » ont été remplacés.

## Contenu repris

| Dossier / fichier | Origine dans EDP |
|---|---|
| `App.css` | `src/App.css` (thèmes clair/sombre, variables, styles globaux) |
| `components/app/*` | `src/components/app/*` : Header, Dashboard, Grades, Homeworks, Timetable, Messaging, Settings, Account |
| `components/Login/*` | `src/components/Login/*` (Login, LoginForm, A2FLogin, LoginBottomSheet) |
| `components/generic/*` | `src/components/generic/*` (Window, Tabs, Button, PopUp, BottomSheet, Tooltip…) |
| `components/graphics/*` | `src/components/graphics/*` (icônes) |
| `components/Errors/Error404.*` | `src/components/Errors/Error404.*` |
| `utils/*` | `src/utils/*` (sauf `iframeRequest`) |
| `sorters.js`, `gradesStore.js` | fonctions de tri extraites de `src/App.jsx` (`sortGrades`, `sortNextHomeworks`, `sortDayHomeworks`, `sortMessages`, `sortMessageFolders`, `sortMessageContent`, `sortSchoolLife`, `enrichTimetableWithHomework`, `addNewGrade`, `deleteFakeGrade`…) |

Polices : Inter (paquet npm `@fontsource-variable/inter`, OFL) et Luciole (© Laurent Bourcellier & Jonathan Perez, CC BY 4.0, <https://luciole-vision.com>,
fichiers `woff2`/`woff` dans `apps/web/public/fonts/Luciole`).

## Non repris

LandingPage, Feedback, Lab, Museum, Canardman et la mascotte (toutes ses illustrations), UnsubscribeEmails,
EdpUnblock, PatchNotes, WelcomePopUp, Policy, StoreCallToAction, liens Discord/GitHub/version, `src-tauri`,
`server`, `emails`, `public/` (sauf la police Luciole), `src/data` (données de démonstration), la police Panton
Rust, et tout appel aux serveurs d'EDP (webhooks, statistiques, mails, cache distant, `unblock.ecole-directe.plus`).

## Modifications apportées par Panel

- **Données** : plus aucun appel à `api.ecoledirecte.com` depuis le navigateur. `App.jsx` ne contient plus que
  le contexte `AppContext` ; son état et ses fonctions de chargement sont fournis par
  `apps/web/src/edp/EdpProvider.tsx`, qui passe par `apps/web/src/edp/data.ts` et les endpoints du backend
  `/api/ecoledirecte/*` (le jeton École Directe reste côté serveur).
- **Identifiants** : suppression de tout stockage local du jeton, des comptes et des identifiants École Directe
  (`localStorage`, « rester connecté », chiffrement `crypto-js`), ainsi que des dépendances `crypto-js`, `uuid`
  et `js-sha256` (`utils/utils.js`). Les préférences d'affichage restent en `localStorage` (try/catch).
- **Connexion** : `Login.jsx` est une mise en page qui reçoit le formulaire de Panel (compte Panel + TOTP,
  École Directe + QCM, Google) ; `LoginForm.jsx` est devenu un formulaire de présentation ; `A2FLogin.jsx`
  reçoit la question et les propositions de notre backend et renvoie l'index de la réponse ;
  `LoginBottomSheet.jsx` sert à la reconnexion École Directe quand le jeton a expiré côté serveur.
- **Header** : entrées de navigation supplémentaires (Tâches, Agenda, Gmail, Admin), modules École Directe
  masqués quand il n'est pas rattaché, entrée « Emploi du temps » retirée (le composant Timetable est affiché par
  l'Agenda du panel, couche « Cours » ; `/timetable` y redirige), numéro de version, easter egg sonore, retour, patch notes et mentions
  légales retirés ; `AccountSelector.jsx` : liens du panel, avatar à initiales, `agenda` à la place de `timetable` dans le plan du site.
- **Identité** : logo et nom remplacés par ceux de Panel (`PanelLogo.jsx`, `PanelLogoFullWidth.jsx`, dessins
  originaux) ; mascotte remplacée par une illustration neutre originale (`EmptyStateIllustration.jsx`) ;
  titres de pages « … • Panel » ; textes mentionnant Ecole Directe Plus ou sa mascotte réécrits.
- **Aucune requête externe** : Chart.js et les confettis viennent des paquets npm (`utils/vendorLibs.js`) au
  lieu de `cdn.jsdelivr.net` ; police Inter servie localement au lieu de Google Fonts ; `utils/html.js` retire
  avec DOMPurify les ressources externes (images, médias, styles) du contenu des messages.
- **Divers** : accès au `localStorage` protégés par try/catch (`Timetable.jsx`, `Settings.jsx`) ; clés React des
  listes de documents (`Account.jsx`) ; attributs SVG en camelCase (`FolderIcon.jsx`) ; couleur des matières sans
  `js-sha256` (`utils/utils.js`) ; images distantes du cadre holographique et du fond des paramètres remplacées
  par des dégradés CSS ; liens promotionnels d'EDP (Discord, GitHub) retirés des textes.

- **Matière retirée du calcul des moyennes** : un déclencheur « œil » (`Grades/SubjectExclusionTrigger.jsx`, nouveau),
  placé à côté du « + » de simulation de chaque matière (`Grades/Results.jsx`, `Grades/MobileResults.jsx`), l'exclut de
  la moyenne générale, de la moyenne de classe générale et des moyennes de catégorie ; la ligne reçoit la classe
  `excluded` (atténuée, styles dans `panel/panel.css`). Points d'extension à réappliquer lors d'une mise à jour d'EDP :
  `gradesStore.js` (`toggleSubjectExcluded`, drapeau `subject.excluded` posé dans `sortGrades`, choix mémorisés par
  période dans `localStorage` clé `panel:edp:excluded-subjects`), `utils/gradesTools.js` (`calcGeneralAverage`,
  `calcClassGeneralAverage`, `calcCategoryAverage` ignorent `excluded`), `Grades/Grade.jsx` (`getSummedCoef`) et
  `EdpProvider.tsx` (`toggleSubjectExcluded` dans le contexte).

- **Objectif de moyenne par matière** : `Grades/Results.jsx` et `Grades/MobileResults.jsx` appellent
  `renderSubjectGoal?.(idx, selectedPeriod)`, lu dans `AppContext`, juste après `SubjectExclusionTrigger`. Le
  déclencheur, la note à obtenir et la fenêtre sont dans `panel/grades/GradeGoals.tsx`, fourni par
  `EdpProvider.tsx` (`subjectGoalRenderer`). À réappliquer lors d'une mise à jour d'EDP : cette ligne et la lecture du
  contexte, dans les deux fichiers.

- **Moyenne de classe des graphiques** : l'API du panel ne fournit pas la moyenne de classe par matière, seulement
  celle de chaque note. `gradesStore.js` (fin de `sortGrades`, boucle « add the average of all subjects ») recopie dans
  `subjectsComparativeInformation` la `classAverage` calculée depuis les notes (une ligne, commentaire `Panel`), pour que
  la courbe « Moyenne classe » des graphiques `Charts.jsx` s'affiche.

- **Points forts et points faibles** : `Grades/Strengths.jsx`. EDP classe les matières par écart à la moyenne de la
  classe, mais prenait la moyenne entière comme écart pour une matière sans moyenne de classe, qui passait alors devant
  toutes les autres ; Panel la compare à la moyenne générale de la classe. Le rang des points faibles
  (`ratedSubjectsNumber`) ne compte plus les catégories ni les matières sans moyenne. À réappliquer lors d'une mise à
  jour d'EDP.

- **Photo de profil** : `Account/Account.jsx` affiche `accountsListState[activeAccount].picture` (photo déposée sur
  l'API du panel) à la place de l'avatar à initiales quand elle existe.

- **Résumé de l'année du profil** : `Account/Account.jsx` rend la prop `profileSummary` (`panel/account/ProfileSummary.tsx`)
  à la place du cadre « En cours de développement ». « Dernière connexion » et « Email » sont masqués sans valeur (EDP
  affichait l'heure actuelle et un email vide), et une ligne « Classe » est ajoutée. À réappliquer lors d'une mise à jour
  d'EDP.

- **Pastille de compétences à côté d'une note** : `Grades/Grade.jsx` rend aussi `SkillDots` après une note chiffrée qui
  porte des compétences ; `Grades/Grade.css` ajoute `.grade-container > .skill-dots:not(:first-child)` (espace entre la note et ses pastilles, pas quand les
  pastilles sont seules) et arrondit les pastilles
  (`.skill-dot`), bordure en `--text-color-main`.

- **Échelle de l'interface** : EDP réduisait toute l'interface par `document.documentElement.style.zoom` selon la
  taille de la fenêtre (`handleWindowResize` de `App.jsx`). Panel ne reprend pas ce zoom : les px des fichiers CSS de
  ce dossier sont convertis en rem au build (`postcss-pxtorem`, `rootValue` 10, bordures de 1px et media queries
  conservées, voir `apps/web/vite.config.ts`) et l'échelle passe par le `font-size` de `:root`
  (`apps/web/src/panel/tokens.css`). Les fichiers CSS ne sont pas modifiés. Dans le JS, seules les positions de
  la grille de `Timetable.jsx` (appliquées en rem) et les largeurs de référence de `Notebook.jsx` (multipliées par
  l'échelle) ont été adaptées.

- **Mails à répondre** : `Messaging/Inbox.jsx`, badge `message.panelBadge` (classe `.interrogation-alert`) après la date,
  comme `task.panelBadge` ; l'Inbox n'affiche que du texte et n'a pas d'autre point d'entrée. À réappliquer lors d'une
  mise à jour d'EDP. Son style est dans `apps/web/src/panel/panel.css`.

- **Envoi de messages** : `Messaging/Messaging.jsx`, props `inboxHeaderActions` (bouton « Envoyer un message », en fin
  d'en-tête de la liste) et `renderMessageActions(message)`, transmise à `Messaging/MessageReader.jsx`, qui l'appelle après
  « Marquer comme non lu » (« Répondre »). EDP ne sait que lire les messages. Les rendus sont dans
  `apps/web/src/panel/pages/MessagingPage.tsx`. À réappliquer lors d'une mise à jour d'EDP.

- **Tâches du panel dans le Cahier de textes** : les tâches sont converties en « devoirs » et fusionnées dans
  `sortedHomeworks` par `apps/web/src/edp/EdpProvider.tsx` (voir `apps/web/src/edp/tasks-adapter.ts`) ; le tri et
  l'affichage d'EDP sont inchangés. Points d'extension ajoutés (à réappliquer lors d'une mise à jour d'EDP) :
  - `Homeworks/Task.jsx`, `Homeworks/DetailedTask.jsx` : badge `task.panelBadge` (classe `.interrogation-alert`) ;
  - `Homeworks/DetailedTask.jsx`, pied de carte : `renderPanelTaskFooter(task, day)` (contexte) à la place de
    « Contenu de séance » / « Fichiers » pour une tâche du panel, `renderHomeworkFooterExtra(task, day)` après
    « Planifier » pour un devoir ;
  - `Homeworks/Homeworks.jsx` : prop `notebookHeaderActions` (bouton « Nouvelle tâche »), rendue dans l'en-tête du
    cahier de texte et, quand EDP masque cet en-tête (≤ 869px), en tête de son contenu ; les fenêtres du panel
    (`panelWindows`, vue « tasks », `edPlaceholder`) qui entouraient le cahier sont retirées ;
  - `utils/utils.js` : `fnv1a` (déjà ajoutée par Panel) est exportée.

- **Phrases d'encouragement** : trois appels au contexte, dont les rendus sont dans `apps/web/src/edp/encouragements.tsx`
  (EDP n'a pas d'emplacement pour un texte ajouté à ces endroits). À réappliquer lors d'une mise à jour d'EDP :
  - `Grades/StreakScore.jsx` : `renderStreakEncouragement(streakScore, streakHighScore)`, sous le score ;
  - `Grades/Information.jsx` : `renderGradeEncouragement(selectedElement)`, sous le coefficient d'une note ;
  - `Homeworks/Notebook.jsx` : `renderDayEncouragement(tasks, day)`, après les devoirs du jour sélectionné quand tous
    sont faits.

- **Compétences en pastilles (écart volontaire, 2026-11-29)** : EDP affiche une évaluation de compétence par le
  libellé « Comp » dans la grille Résultats ; Panel l'affiche en pastilles colorées, une par compétence, couleur du
  niveau (les moyennes ne changent pas). Points d'extension, à réappliquer lors d'une mise à jour d'EDP :
  - `Grades/SkillDots.jsx` (nouveau) : composant de pastilles et échelle des couleurs ;
  - `Grades/Grade.jsx` : import de `SkillDots`, et la branche « Comp » (`grade.value === "Comp"`) rend `SkillDots`
    au lieu du libellé ;
  - `Grades/Grade.css` : styles `.skill-dots` et `.skill-dot` (en fin de fichier) ;
  - `Grades/Results.jsx` : import de `SkillDots`, et la ligne « Comp » de la légende devient une légende de pastilles.
  - `Dashboard/LastGrades.jsx` : la note passée à `Grade` reçoit aussi `skill`, sinon les pastilles des dernières
    notes restent grises (« non évaluée »).

- **Mise à jour EDP 0.5.1 (`a7ac790` → `b7c9a5b`)** : fusion à trois voies des fichiers modifiés par EDP
  (`Dashboard.css`, `Homeworks/{DetailedTask,Homeworks,Notebook,Task}.jsx`, `Notebook.css`, `Timetable.{jsx,css}`,
  `OutlineEffectDiv.css`, `Window.jsx`) ; les changements de `App.jsx` sont reportés dans `sorters.js`
  (`homeworkMatchesCourse`, `enrichTimetableWithHomework`, `hasDetailedHomeworkDay`, `storedCourseworkForCourse`,
  fichiers des devoirs avec `idDevoir` ; `mapTimetableCoursework`, retiré par EDP, est supprimé) et dans
  `apps/web/src/edp/EdpProvider.tsx` (`fetchTimetable` range les devoirs à venir et le détail des jours passés dans
  `sortedHomeworks`, `fetchTimetableCoursework` réutilise une journée déjà chargée, `changeUserData` accepte une
  fonction, `enrichTimetableWithHomework` dans le contexte, sans les tâches du panel). PatchNotes n'est pas repris.
  Points à réappliquer lors d'une prochaine mise à jour :
  - `Timetable/Timetable.jsx` : couches du panel (`OverlayCard`, `overlayItems`, `layerControls`, `onPeriodChange`,
    `onOverlaySelect`, `title`, `edEnabled`, qui passe avant le test `isLoggedIn` et le préchargement des semaines
    voisines) ; positions et hauteur d'heure en px de design (`toRem`, hauteurs mesurées divisées par `remScale()`),
    y compris `left`/`width` des cours simultanés et l'aperçu `DashboardTimetable` ; accès au stockage protégés
    (`readStorage`, try/catch) ; hauteur d'heure minimale `MIN_HOUR_HEIGHT` (classe `scrollable` sur
    `.timetable-grid-body`, défilement dans `panel/panel.css`) ;
  - `Homeworks/Homeworks.jsx` : écriture `sessionStorage` du jour sélectionné dans un try/catch ;
  - `sorters.js` : les fichiers d'un contenu de séance seul (`sortDayHomeworks`) reçoivent `idDevoir`, comme le
    faisait `mapTimetableCoursework` pour le téléchargement depuis l'emploi du temps ;
  - `Homeworks/Notebook.jsx` : `TASK_MAX_WIDTH` multiplié par `remScale` dans le nouveau `scrollTo` d'EDP ;
  - `Dashboard/Dashboard.jsx` : la colonne de droite garde les fenêtres du panel ; l'aperçu `DashboardTimetable`
    d'EDP n'y est pas affiché (place insuffisante à côté des fenêtres du panel) ;
  - `panel/mobile.css` : sur mobile, la grille de l'emploi du temps garde la hauteur de l'écran (EDP la fait tenir
    dans la place laissée par la barre d'outils) ; zones tactiles des nouveaux boutons (week-end, impression).

Les autres fichiers sont repris sans modification de fond. Les modifications sont signalées par un
commentaire « Panel : » dans le code.

- **Paramètres** : `Settings/Settings.jsx` n'est plus rendu, seul `Settings.css` est utilisé. Ses réglages sont recomposés
  en sous-pages dans `apps/web/src/panel/settings/`, avec les mêmes `id` et classes ; lors d'une mise à jour d'EDP, y
  reporter les réglages ajoutés.
