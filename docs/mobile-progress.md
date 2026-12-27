# Version mobile / tactile : suivi

Objectif : une app vraiment pensée pour le tactile, **sans rien changer au desktop**. En cas de reprise : relire ce
fichier et `git log`, puis reprendre à « Prochaine action ».

## Plan validé

| #   | Étape                                                                                                   | État |
| --- | ------------------------------------------------------------------------------------------------------- | ---- |
| 1   | Analyse (inventaire page par page, EDP réutilisé)                                                       | fait |
| 2   | Défilement : barres masquées, `overscroll-behavior`, `dvh`, scroll imbriqué                             | fait |
| 3   | Navigation : barre du bas (Accueil, Cahier, Agenda, Notes, Plus) + sheet « Plus », safe-area, fenêtres  | fait |
| 4   | Tactile : zones 44px, `:hover` sous `hover: hover`, `:active`, tap highlight, `touch-action`, sélection | fait |
| 5   | Champs et clavier : 16px, `inputmode`/`enterkeyhint`/`autocomplete`, VisualViewport                     | fait |
| 6   | Gestes : tirer pour rafraîchir, glisser une carte, glisser pour fermer une sheet (+ réglage)            | fait |
| 7   | Vérification : lint, typecheck, tests, e2e mobile, captures 375/390/412/768 + 1440/1920                 | fait |

## Décisions (validées)

- **Détection** : `@media (pointer: coarse)` pour ce qui concerne le doigt (barres masquées, 44px, `touch-action`,
  tap highlight, sélection, `:active`, champs 16px) ; `@media (hover: hover)` pour envelopper les `:hover` ;
  `max-width: 767.98px` pour la mise en page (barre du bas à libellés + « Plus », colonne unique). 767.98px = seuil
  déjà utilisé par `tokens.css` et `PanelModal`.
- **Barre du bas** : EDP en a déjà une sous 869px (icônes seules). Entre 768 et 869px on la garde telle quelle (zones
  44px + barres masquées). Sous 768px : 5 onglets fixes (Accueil, Cahier de textes, Agenda, Notes, Plus). Sans
  École Directe, « Notes » est remplacé par « Mail » (Gmail).
- **Glisser une carte** : vers la droite seulement = « fait » (pas de conflit avec le carrousel horizontal du cahier).
- **Carrousel du Cahier de textes** (EDP, `.notebook-container` en scroll-snap horizontal, un `.tasks-container` par
  jour) : conservé, c'est la mise en page mobile native d'EDP. Barres masquées, `overscroll-behavior-x: contain`.
- Aucune modification de `vendor/edp` prévue ; tout point d'extension éventuel sera documenté dans `NOTICE.md`.
- Les surcharges tactiles vivent dans `apps/web/src/panel/mobile.css` (importé après `floating.css`, sélecteurs
  `:root …` pour battre la spécificité d'EDP).

## Journal

- **1. Analyse** : 9 pages à 390 et 768px, aucun débordement horizontal. Cibles < 44px (45 sur l'Accueil, 104 sur
  Paramètres), barres `::-webkit-scrollbar` de 20px imposées par `App.css`, ~60 `:hover` non protégés, peu
  d'`inputmode`/`enterkeyhint`, pas de `visualViewport`, aucun geste.

- **2. Défilement** : `panel/mobile.css` (importé dans `main.tsx`). Sous `pointer: coarse` : `scrollbar-width: none` et
  `::-webkit-scrollbar { display: none }` (!important, EDP et ScrollShadedDiv ont des sélecteurs plus précis),
  `overscroll-behavior: none` sur html/body et `contain` sur main.content, popups et sheets (`-x: contain` seulement sur fenêtres et carrousel, voir correctif ci-dessous),
  `100dvh` sur html/body/#root/#app, `scroll-behavior: auto`. Carrousel du cahier : `70vh` → `70dvh`. Sous 768px,
  les fenêtres du panel (Admin) n'ont plus de défilement interne (la page défile). Vérifié à 390px : le défilement
  de `main.content` fonctionne, Admin 274/274 · 163/163 · 1478/1478 (contenu/hauteur), aucun débordement ; à
  1440px, `scrollbar-width` reste `auto` (rien ne change). Défilement interne conservé : jours du carrousel du
  Cahier (mise en page native d'EDP).

- **3. Navigation** : `panel/mobile/MobileNav.tsx` (barre fixe, rendue seulement sous 768px) et
  `panel/mobile/navigation.ts` (logique pure : onglets, entrées de « Plus », onglet actif). Choix : plutôt que de
  retoucher `vendor/edp/Header` (il rend un `Link` par entrée, impossible d'y mettre un bouton « Plus »), la barre
  d'EDP reste montée (elle calcule les badges) et `mobile.css` la masque sous 768px ; la nouvelle barre reprend
  ses classes (`header-button`, `selected`, badges `.notifications`) et ses tokens. « Notes » avec École
  Directe (Messagerie et Gmail passent alors dans « Plus »), sinon « Mail » = Gmail. Sheet « Plus » = `PanelModal` (bottom sheet) :
  Messagerie, Gmail, Administration, Paramètres, Compte, Se déconnecter. Badges : messagerie sur Mail, notes + compte
  sur Plus. `padding-bottom` de `main.content` = barre + `safe-area-inset-bottom`. Safe-area haut/côtés sur `#app`
  (coarse). Titres de fenêtre : 18px / 40px de haut sous 768px. Les fenêtres EDP s'empilent déjà en colonne ≤ 869px.
  Aucune modification de `vendor/edp`.

- **4. Tactile** : `:hover` → plugin PostCSS `apps/web/postcss-hover-media.ts` (branché dans `vite.config.ts`) qui
  enveloppe, au build, chaque règle `:hover` (146 règles, EDP et panel) dans `@media (hover: hover)` ; `vendor/edp`
  reste intact, desktop identique (même règle, même place, même spécificité). Tests : `test/postcss-hover-media.test.ts`.
  `mobile.css` : `-webkit-tap-highlight-color: transparent`, `touch-action: manipulation`, `:active` (opacité 0,65,
  `:where` = spécificité nulle pour laisser gagner les `:active` d'EDP), `user-select: none` + `-webkit-touch-callout`
  sur boutons, onglets, options, cases, en-têtes de fenêtre, barre du bas (le contenu reste sélectionnable).
  Zones 44px sous `pointer: coarse` : `min-height` pour les contrôles pleins, pseudo-élément transparent
  (`inset: -7px`) pour cases, flèches de date, info-bulles. Mesuré à 390px : de 45/53/104 cibles < 44px à 2/4/15.
  Reste (non traité) : steppers `NumberInput` (17-19px de haut, empilés ; le champ se tape), options du thème
  (32px de large), boutons du calendrier de l'Agenda (34-39px), libellés de formulaire (non interactifs).
  Tests de la logique de navigation : `test/mobile-navigation.test.ts`.

- **5. Champs et clavier** : tous les champs mesurés à 18px (EDP) ; plancher de 16px en `:where()` (spécificité
  nulle) sous `pointer: coarse`. `inputMode` / `enterKeyHint` / `autoComplete` / `autoCapitalize` / `spellCheck` sur
  les champs du panel : identifiant et mot de passe (connexion, comptes, Paramètres), TOTP (`one-time-code`,
  `pattern`), destinataire (`type=email`), objet, recherche Gmail (`type=search`), durée (`numeric`), nom affiché,
  note d'invitation, filtre d'audit. `TextInput` d'EDP ne connaît pas `type=number` (il le convertit en `text`) :
  la durée passe par `inputMode="numeric"`. Non traités : champs de `vendor/edp` (connexion EDP, recherche de la
  Messagerie). Clavier : `panel/mobile/keyboard.ts` (`keyboardInset` pur + `useKeyboardInset`, VisualViewport,
  publie `--kb-inset` sur `<html>` et fait défiler le champ actif en vue) ; les bottom sheets remontent de
  `--kb-inset`, leur hauteur suit, la rangée de boutons reste collée en bas. Correctif au passage : la variante
  `wide` (éditeur de tâche, Planifier) gardait `max-width: 60rem` sur mobile et n'était pas pleine largeur.
  Non vérifié en conditions réelles : Playwright n'ouvre pas de clavier virtuel ; seule la fonction pure est testée.

- **6. Gestes** : `panel/mobile/gestures.ts` (règles pures + `DragTracker`), `GestureLayer.tsx` (écouteurs
  document, aucune modification de vendor/edp), `refresh.tsx` (registre de l'action « actualiser » par page).
  _Conflit avec le défilement_ : axe verrouillé après 10px, le vertical l'emporte (horizontal seulement si
  |dx| > 1,5 × |dy|), axe figé ensuite, un geste ne démarre que si rien ne peut défiler plus haut, `preventDefault`
  seulement une fois le geste engagé, second doigt / `touchcancel` = annulation.
  - **Tirer pour rafraîchir** (Cahier : `refreshApp`, Agenda : rechargement de la semaine, Messagerie : `refreshApp`,
    Gmail : synchro directe) ; seuil ~61px, pastille ronde au style EDP (`.panel-ptr`). Équivalent sans geste :
    « Actualiser la page » dans la feuille « Plus », plus « Actualiser » (Agenda) et « Synchroniser » (Gmail).
  - **Glisser une carte** (`.upcoming-assignments`, `.task`, `.detailed-task` non faites) vers la droite : la case
    est cliquée programmatiquement (la logique d'EDP et des tâches ne change pas), notification « Annuler » (6 s).
    Seuil 40 % de la largeur (≥ 96px) ou geste vif ≥ 48px. Désactivable : Paramètres → Présentation (appareils
    tactiles ; `touchGestures`, par appareil). `touch-action: pan-y` sur les cartes seulement quand actif.
  - **Fermer une sheet** en la glissant vers le bas (≥ 120px ou geste vif), depuis le haut de la feuille ; la
    fermeture reprend l'animation d'EDP à partir du doigt (`--sheet-drag`) ; poignée visuelle ; la croix reste.
  - `prefers-reduced-motion` : pas de transition ajoutée ; la carte et la sheet suivent le doigt (manipulation
    directe), les boutons équivalents restent.
  - **Compromis assumé** : dans le carrousel du Cahier (mobile), un glissement horizontal qui commence sur une
    carte est pour la carte ; on change de jour en glissant depuis l'en-tête du jour / les marges, avec les
    flèches ou le calendrier, ou en désactivant le geste dans les Paramètres. (Je pensais à tort que « droite
    seulement » évitait tout conflit : un glissement vers la droite est aussi « jour précédent ».)
  - Tests : `test/mobile-gestures.test.ts` (seuils, axe, annulation, vitesse, conflit avec le défilement).
    e2e : `scripts/e2e-flows.mjs` (bloc mobile : évènements tactiles CDP).

- **7. Vérification** : `pnpm lint`, `pnpm format:check`, typecheck, `pnpm -r test` (shared 28, web 94, api 181)
  passent ; `scripts/e2e-flows.mjs` : 30 parcours OK (22 existants + bloc mobile tactile 390×844 DPR 3 + tablette).
  - _Desktop avant/après_ (1440 et 1920, clair et sombre, 9 pages, commit 26a301b contre HEAD) : pas de différence
    de style ni de mise en page. Le bruit entre deux prises identiques (position du carrousel, dates relatives du
    mock) est du même ordre ; comparaison complémentaire des rectangles et de `scrollbar-width` / `overflow` /
    `user-select` / `touch-action` de ~500 éléments par page : identique hors ce bruit.
  - _Bug trouvé par les captures et corrigé_ : `#app { height: 100dvh }` cassait `height: inherit` du header
    d'EDP (barre à 768–869px tactile étirée, icônes hors écran). `#app` reste à `height: 100%` + `max-height: 100dvh`.
    Garde-fou ajouté à l'e2e.
  - Captures : 375 / 390 / 412 / 768 / 1440, clair et sombre, 9 pages ; popups à 390 et 768.

- **Correctif (défilement bloqué dans les fenêtres)** : `overscroll-behavior: contain` sur `.window .window-content`,
  `.tasks-container` et `.notebook-container` coupait le chaînage vers `main.content` : un doigt posé dans une
  fenêtre (même sans contenu à faire défiler) ne faisait plus défiler la page, seul le fond le faisait. Ces blocs
  ne contiennent plus que l'axe horizontal (`overscroll-behavior-x`). Le geste « glisser pour fermer » tient compte
  aussi des blocs défilants à l'intérieur de la feuille (il ne démarre que s'ils sont tous en haut).

## Prochaine action

Rien : chantier terminé. Pistes (non traitées) : steppers `NumberInput`, boutons du calendrier de l'Agenda < 44px,
champs de `vendor/edp` (recherche Messagerie), vérification sur appareil réel (clavier virtuel, iOS Safari).

## Audit responsive (corrections)

- **Pied « Politique de confidentialité »** (connexion, invitation, consentement) : il recouvrait le bouton principal
  à 375×667. Sous 767.98px ou en tactile, `auth.css` le remet dans le flux sous le cadre, qui défile.
- **Zones de toucher** : pseudo-élément transparent étendu à `.info-icon`, `.arrow`, `.grade-simulation-trigger`,
  `.badge-container` ; `min-width` de 44px sur `.option`, `.cancelled-toggle`, `a.grade` ; boutons de l'Agenda à 44px ;
  stepper de `NumberInput` côte à côte (champ de 146px, boutons de 44px de large).
- **Erreur de chargement de l'Agenda** : en haut de l'écran sous 767.98px, elle ne masque plus les jours ni la barre
  du bas.
- Mesuré après correction (375, 390, 768) : aucun débordement horizontal, plus de cible tactile sous 43px sauf
  quelques cases serrées de Paramètres (40px de haut).
- Non vérifié : appareil réel, clavier virtuel, iOS Safari.

## Annonces (2026-12-20)

- Fenêtres d'annonce en bottom sheet (règle commune des `PanelModal`) ; une annonce « Urgent » ne se ferme que par
  « J'ai compris » : `GestureLayer` ignore le glissement d'une feuille sans croix, `mobile.css` retire sa poignée.
- Bandeau des annonces « Urgent » au-dessus du contenu, hors de la barre du bas, 44px de haut au moins, titre seul sous
  767.98px. Formulaire admin : niveau et expiration l'un sous l'autre. Vérifié à 375, 390 et 768 (y compris un vrai
  glissement tactile : il ferme une annonce « Information », pas une « Urgent »).

## Double authentification des admins (2026-12-22)

- Fenêtre du code en bottom sheet (règle commune des `PanelModal`), clavier numérique et `one-time-code` ; écran d'ajout
  sur la mise en page de la connexion, qui défile à 375×667. Vérifié à 375, 390 et 768 px.

## Notifications push

- **Réglage** : `panel/settings/NotificationsSection.tsx`, sur le modèle de `Settings.jsx` (`.setting`, `.setting-label`,
  `.split-heading`) avec `CheckBox`, `InfoButton` et `Button`. `BellIcon` est dessinée dans `panel/icons.tsx` : EDP n'a
  pas de cloche.
- **Appareil** : `panel/push/device.ts` (abonnement, réabonnement après reconnexion du même compte, jamais pour un
  autre). Réception et toucher dans `sw/service-worker.ts` ; la page s'ouvre dans la fenêtre existante. L'icône de la
  barre d'état Android est `public/icons/badge-96.png` (silhouette blanche).
- **Vérifié** : clair et sombre à 1440, 768, 390 et 375 px, états bloqué, non pris en charge et erreur ; réception et
  toucher avec le vrai service worker dans Chromium. Pas encore essayé sur un vrai téléphone Android.
- **Nouveaux devoirs** (2026-12-22) : même case que « Nouvelles notes ». Réglage et erreur vérifiés au doigt à 375, 390 et
  768 px, et à 1440 px, en clair et sombre.

## Neige de Noël et fenêtres empilées (2026-12-23)

- Sous 869 px, l'écart entre fenêtres passe à `--space-12` pendant l'événement de Noël d'EDP : la neige d'un titre ne
  recouvre plus le bas de la fenêtre précédente.
- Messagerie : le texte d'attente du lecteur ne passe plus sous le titre « Message ».

## Application Android (2026-12-27)

- Coquille Capacitor (`apps/android`) autour du site ; code web dans `panel/native/`, sans effet hors de l'app. Détail,
  publication et points à tester : [`android.md`](android.md).
- **Retour** : plein écran, mini-tour, menu ouvert, dernière fenêtre (par sa croix, sinon Échap), page précédente, sortie.
  Une fenêtre qui refuse Échap (`PanelModal dismissible={false}`) garde le retour.
- **Écran « Mise à jour »** (Paramètres, dans l'app seulement) : modèles `Settings.jsx` (`.setting`, `.split-heading`),
  `.calendar progress` pour la progression et `#account .frame` pour les notes de version. Icône `DownloadIcon` d'EDP.
- **Fichier enregistré** : notification d'EDP avec un bouton « Ouvrir », affichée 6 s.
- **Page de secours** : `Error404` d'EDP, avec ses vraies feuilles de style.
- **Vérifié** dans Chromium avec un faux pont natif : tous les états à 375 px, principaux états à 390, 768 et 1440 px, en
  clair et sombre ; retour, fichiers et impression. Pas encore essayé sur un vrai téléphone.
