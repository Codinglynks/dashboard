# Pages du panel « natives EDP » : suivi

Objectif : chaque page et popup de `apps/web/src/panel/` doit être indiscernable d'une page native d'Ecole Directe
Plus (mêmes espacements, typographie, composants), sans changement fonctionnel et sans modifier `vendor/edp`.
Exception documentée : les écarts volontaires ci-dessous (dont une modification de `vendor/edp` signalée par `// Panel :`).

## Versions et patch notes (2026-12-27)

Modèle : `PatchNotes.jsx` / `PatchNotes.css` d'EDP (`InfoPopUp`, hash `#patch-notes`, entrée « Patch Notes » du menu du
compte) et `#version-tag` du header. Recomposés dans `apps/web/src/panel/releases/`, sans modifier `vendor/edp` : le
numéro est placé par un portail sous le logo. Contenu : dernière release GitHub (`docs/wiki/Configuration.md`). Écarts :
pas d'emoji, ni contributeurs, ni liens (dépôt privé).

## Écarts volontaires

- **2026-11-29 — compétences affichées en pastille colorée dans la grille Résultats, au lieu du libellé « Comp »
  d'EDP.** Une évaluation de compétence affiche une pastille par compétence, de la couleur de son niveau (échelle
  de la vue Compétences d'EDP, « Non évaluée » en gris), comme une note colorée. Pas de texte « Comp » à l'écran : un
  `aria-label` et un `title` donnent la compétence et son niveau. Les moyennes ne changent pas.
  - Fichiers : `apps/web/src/vendor/edp/components/app/Grades/SkillDots.jsx` (nouveau), `Grade.jsx` (branche « Comp »),
    `Grade.css` (styles), `Results.jsx` (légende) ; `apps/web/src/edp/adapter.ts` (niveaux transmis, valeur vide) ;
    backend : `packages/shared/src/ed-protocol.ts` (`normalizeGrades` garde les évaluations de compétence),
    `apps/api/migrations/0007_grade_skills.sql` (colonne `skills`), `apps/api/src/services/ed.ts`.
  - Données : une évaluation de compétence n'est enregistrée qu'à la prochaine synchronisation ; les évaluations
    déjà importées n'ont pas de niveaux tant qu'elles ne sont pas resynchronisées.
  - À réévaluer à chaque mise à jour d'EDP : si EDP change le libellé « Comp » ou la forme de `elementsProgramme`,
    ce point doit être revu (voir `NOTICE.md` de `vendor/edp`).

## Règles

- Ce qui imite un composant EDP utilise les tokens `--edp-*` (`panel/tokens.css`, valeurs copiées de `vendor/edp`).
  `--space-*` (grille de 4px) reste pour les mises en page propres au panel. Pas de mélange dans un composant.
- Composants EDP d'abord (`edp/components.ts`), sinon wrapper dans `panel/ui.tsx` avec les valeurs exactes d'EDP.
- Le `.window-content` d'EDP n'a pas de padding : `PanelWindowBody` reprend celui de
  `.upcoming-assignments-container` (padding 15px, gap 10px).
- Aucun `line-height` ni `letter-spacing` propre au panel dans les composants EDP (EDP n'en définit pas).
- Popups : 425px par défaut (`#pop-up-background` d'EDP), variante large 600px pour Planification et l'éditeur
  de tâche ; bottom sheet sous 768px.
- Listes courtes : `DropDownMenu` d'EDP. `PanelTextArea` / `PanelDateInput` : bordure, rayon et police de `TextInput`.

## Correspondances principales

| Panel                     | EDP                                                                                         |
| ------------------------- | ------------------------------------------------------------------------------------------- |
| Contenu de fenêtre        | `.upcoming-assignments-container`                                                           |
| Carte de tâche            | `.task` + `.detailed-task` (+ `.task-header`, `.add-date`, `.task-content`, `.task-footer`) |
| Priorité, chips           | `.interrogation-alert`                                                                      |
| Cadre (Admin)             | `#account .frame`                                                                           |
| Barre d'onglets + actions | `Tabs` + `Button`, `.panel-toolbar`                                                         |

## Avancement

| Groupe                      | Pages                                                                                                                                                                       | État                            |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| 1. Fondations               | tokens `--edp-*`, `PanelWindowBody`, `PanelToolbar`, `PanelTextArea`, `PanelDateInput`                                                                                      | fait                            |
| 2. Tâches et Planification  | éditeur de tâche, popup Planifier (`TasksWindow` et `SuggestionsWindow` remplacées : tâches dans le Cahier de texte, suggestions dans l'Agenda, voir `travail-progress.md`) | fait                            |
| 3. Administration           | Inviter, Invitations, Comptes, journaux, lien de mot de passe                                                                                                               | fait (vérifié 1440 / 768 / 375) |
| 3b. Accueil                 | `DashboardPage`                                                                                                                                                             | fait                            |
| 4. Mail, Paramètres, Compte | `GmailView`, `PanelSettings`, `EdLinkForm`, `AccountPage`                                                                                                                   | fait                            |
| 5. Connexion / auth         | `LoginPage`, `AccountForms` (auth.css sur `--edp-*`)                                                                                                                        | fait (à vérifier visuellement)  |
| 6. Popups                   | `PanelModal` (42,5rem par défaut, `wide` 60rem, bottom sheet < 768px)                                                                                                       | fait                            |

## Journal

- **Tâches / Planification** : cartes de tâche = `.task` + `.detailed-task` (padding 15px, bordure 3px, rayon 10px, gap 5px,
  `.task-header`, `.add-date`, `.task-content`, `.task-footer`) ; priorité = cotes d'`.interrogation-alert` ; créneaux
  = cotes de `.task-footer-button`. Barre onglets + actions : `.panel-toolbar` (container query à 56rem : actions à
  droite en fenêtre large, sous les onglets et à parts égales en fenêtre étroite ; onglets sans « … », retour à la
  ligne ; aucun défilement horizontal à 375px). Popups : 42,5rem par défaut, `wide` (60rem) pour l'éditeur et Planifier.
  Comparaison avec le Cahier de textes : les cartes du panel ne sont pas plus serrées que celles d'EDP, qui utilise le
  même gap de 5px et `line-height: normal`. `scripts/e2e-flows.mjs` : sélecteurs `.panel-task h4` et `.panel-slot`.
- **Administration** : fenêtres sur `PanelWindowBody` ; comptes et invitations = cartes de tâche (`.panel-task`,
  `.task-header`, `.add-date`) ; pastilles (rôle, statut, méthodes de connexion) sur les cotes d'`.interrogation-alert` ;
  boutons et pastilles avec `gap` régulier de `--edp-gap-s`, retour à la ligne propre ; onglets d'administration dans
  `PanelToolbar` (« Synchronisati… » n'est plus tronqué) ; filtres des journaux : premier choix `all` (le `DropDownMenu`
  d'EDP affichait des points quand `options[0]` était vide), requête inchangée. Pas de `PanelFrame` : la fenêtre sert
  déjà de cadre (le `.frame` d'EDP n'existe que dans la page Compte).
- **Accueil** : fenêtres sur `PanelWindowBody` ; agenda, tâches et mails en cartes compactes (`.panel-task-compact` :
  10px / 15px, comme les rangées `.upcoming-assignments`) ; créneaux = `.panel-slot`. Les classes `.panel-list*` et
  `.panel-chip*` sont supprimées.
- **Mail** : barre de recherche d'EDP inchangée, boutons Actualiser / Écrire avec la marge de l'`#inbox` (10px) ;
  zone de texte d'écriture en `PanelTextArea`.
- **Paramètres / Compte** : sections sur `.setting` d'EDP (marge 20px sous les titres, `gap` 10px / 20px) ; champs
  d'heure et de durée en `.panel-input` (ils s'affichaient en blanc) ; `.panel-identity` en carte `.task`.

## Ce qui ne colle pas encore à EDP

- **Titre des popups** : `h2` en `--font-size-24` / 800, choix du panel ; les popups d'EDP n'ont pas de titre
  équivalent (InfoPopUp utilise un `h2` plus petit). À aligner si besoin.
- **Textarea, date, heure, durée** : EDP n'a pas de composant pour ces champs ; `.panel-input` reprend la bordure, le
  rayon et la police de `TextInput` mais pas son conteneur (hauteur 3em), donc la hauteur peut différer de quelques px.
- **Pastilles** : le rayon de 7px (`0.7rem`) est en dur, `.interrogation-alert` d'EDP n'a pas de token.
- **Fond des cartes** : `.panel-task` est en `--background-color-2` comme la fenêtre qui le contient (fidèle à `.task`
  d'EDP) ; le contraste ne vient que de la bordure de 3px.
- **Tableaux d'administration** (journaux, audit, synchronisations) : EDP n'a pas de tableau ; espacements en
  `--space-*` (mise en page propre au panel).
- **Filtre « Toutes catégories »** : valeur `all` côté composant, `''` dans la requête (voir Administration).
- **Cahier de textes** : les cartes du panel ne sont pas plus serrées que celles d'EDP (même gap de 5px, `line-height:
normal`). Si le texte reste trop serré à l'usage, c'est un défaut d'EDP à corriger partout, pas seulement dans le panel.
- **`e2e-flows.mjs`** : l'étape Ctrl+Alt+4 échouait une fois sur deux avant ce chantier (le raccourci n'est actif
  qu'après le chargement) ; elle réessaie maintenant.
- Non vérifié visuellement : la page de connexion et les popups « nouveau mail » et TOTP (changements limités à des
  tokens). Vérifications faites sur 1920, 1440, 1280, 768, 375 et 960×540 à DPR 2, thèmes clair et sombre : aucun
  débordement horizontal, aucun onglet ni bouton tronqué.

## Audit de la règle n°1 (corrections)

- **Confirmations** : plus aucun `window.confirm`. `panel/ConfirmPopUp.tsx` (`useConfirm`) ouvre la `PopUp` d'EDP via
  `PanelModal` (bottom sheet sous 767.98px), boutons `Button` d'EDP, action destructive en `panel-danger-button`.
- **Valeurs en dur** : résorbées dans `panel.css`, `mobile.css`, `tour.css`, `onboarding.css`, `privacy.css`,
  `auth.css`, via des tokens de `tokens.css` (`--edp-radius-badge`, `--edp-overlay`, `--edp-text-on-header`,
  `--edp-streak-lost-*`, `--radius-round`, `--font-size-field-min`). La base de `lint:edp` ne garde que
  `settings/avatar.ts` (fond blanc du JPEG exporté, invisible dans l'interface).
- **Écarts de rendu voulus** : voile de la visite guidée à 0,4 (valeur de `#pop-up` d'EDP, avant 0,5) ; texte
  monospace remplacé par la police d'EDP.
- **Composants maison remplacés** : boutons-liens de l'onboarding et du consentement, « → Tâche », « Proposer des
  créneaux », « Réessayer » : composant `Button` d'EDP ; « ☰ » et « ✕ » : icônes d'EDP ; « ✓ », « → » et « + » dans
  les libellés supprimés.
- **Décisions du propriétaire** : champs natifs `date`, `time`, `number` et `textarea` conservés ; lien de crédit vers
  EDP (page Compte, licence MIT) conservé.
- Menu « Dossiers » de Gmail : une icône par dossier depuis le 2026-12-22 (voir « Gmail »).

## Annonces des admins (2026-12-20)

- **Modèle EDP des niveaux** : EDP distingue information, avertissement et erreur par la prop `type` de la `PopUp`
  (`info` → `--background-color-2`, `warning` → fond plein `--background-color-warning-1`, `error` → fond plein
  `--background-color-error`). Choix du propriétaire : fenêtre `PopUp` « info » pour les trois niveaux (fonds rouges
  pleins trop peu contrastés en thème sombre, ~3,4:1), niveau porté par le badge de priorité du panel, qui est déjà
  l'échelle d'EDP : `.panel-priority` neutre (« Information »), `.panel-priority-high` en
  `--background-color-warning-1` (« Important »), `.panel-priority-urgent` en `--background-color-soft-error`, le
  rouge de `.interrogation-alert` (« Urgent »). Mise en avant : bordure des cartes d'EDP (`--edp-border-card`, 3px)
  dans la couleur du badge pour « Important » et « Urgent ». Le niveau est toujours écrit en toutes lettres.
- **Fenêtre** : `PanelModal` (PopUp d'EDP, bottom sheet sous 767.98px), une annonce à la fois, « Annonce 1 sur 3 »,
  bouton `Button` d'EDP « Suivante » / « Fermer » / « J'ai compris ». Nouvelle prop `dismissible={false}` : ni croix,
  ni clic à l'extérieur, ni Échap (arrêté à la capture sur `window`), ni glissement ni poignée sur mobile.
- **Bandeau des annonces « Urgent »** : EDP n'en a pas. Choix du propriétaire : la notification d'avertissement
  persistante d'EDP (`.pop-up-notification.extension-warning`, `Notification.css`), en bouton, dans le flux de `#app`
  entre le header et le contenu (au-dessus du contenu quand le header passe en bas), sans flèche de fermeture ; un
  toucher rouvre l'annonce. Conteneur rogné : l'animation d'entrée d'EDP (`translateX(100%)`) élargissait la page sur
  mobile.
- **Admin** : onglet « Annonces » sur le modèle de « Comptes » (formulaire à gauche, cartes `.panel-task.detailed-task`
  à droite, `.done` pour une annonce expirée ou désactivée), filtre `DropDownMenu`, `useConfirm` avant suppression et
  avant de publier ou réactiver une annonce « Urgent ».
- **Écart technique** : le `DropDownMenu` d'EDP donne à chaque option l'`id` de sa valeur ; trois menus de niveaux
  coexistent (filtre, création, modification) : leurs valeurs sont préfixées par le nom du menu.
- **Vérifié à l'écran** (API factice, Playwright) : 1440, 768, 390, 375, thèmes clair et sombre, chaque niveau
  (fenêtre, bandeau, admin, modification, menu du niveau, confirmations, vide, erreur, expirée, désactivée) ; aucun
  débordement horizontal. La guirlande de Noël d'EDP (mode fête) passe au-dessus du bandeau comme au-dessus du
  header. Non vérifié : appareil réel.

## Gmail : libellés, conversations, synchronisation (2026-12-22)

- **Modèle EDP** : `Messaging.jsx` (fenêtres, menu des dossiers), `Inbox.jsx` (liste), `MessageReader.jsx` (lecture).
  La liste est l'`Inbox` d'EDP elle-même : `GmailEdpContext` remplace `sortedMessages` et `messageFolders` dans
  `AppContext`, sans toucher à `vendor/edp`. Le chargement d'une conversation est le `MessageReader` d'EDP, inerte.
- **Libellés = dossiers** : « Boîte de réception », « Envoyés », « Archivés », « Corbeille », puis les libellés de
  l'utilisateur, avec les icônes d'EDP. « Changer de dossier » ajoute le libellé choisi et retire le dossier courant.
- **Conversations** : une ligne par fil, « Lucie Dupré (3) ». À la lecture, les messages déjà lus sont repliés, le
  dernier et les non lus sont ouverts.
- **En-tête** : « Synchroniser » (`RefreshIcon`) et « Envoyer un mail » (`SendIcon`) au style et à la place de
  « Modifier le dossier » (`.edit-folder-tooltip`). Le titre est centré entre les icônes au lieu de l'être dans la
  fenêtre, sinon « Boîte de réception » est tronqué.
- **Sans autorisation** (`gmail.send`, `gmail.modify`) : les boutons restent visibles et une fenêtre renvoie aux
  Paramètres.
- **Écarts voulus** : texte cité (`blockquote`) signalé par un filet, qu'EDP n'a pas ; sept actions dans le pied
  (« Créer une tâche » et « Répondre » en plus), sur deux lignes (quatre puis trois) sous 768px.
- **Corbeille** : « Supprimer » (`DeleteIcon`, comme les brouillons d'EDP) met la conversation à la corbeille sans
  confirmation, puisqu'elle se restaure ; dans la corbeille, « Restaurer » (`InboxIcon`, à la place de « Désarchiver »)
  la remet dans la boîte de réception et « Changer de dossier » dans un libellé. Pas de suppression définitive : Gmail
  vide la corbeille au bout de 30 jours.
- **Correctif commun avec la Messagerie** : au doigt, le menu des dossiers ne s'ouvrait pas (la zone de toucher de
  44px recouvrait le déclencheur), voir `mobile.css`.
- **Vérifié à l'écran** (API factice, Playwright) : 1440, 768, 390 et 375, thèmes clair et sombre, à côté de la
  Messagerie d'EDP ; liste, dossiers, conversation, mail HTML avec image, envoi, réponse ; vide, chargement, erreur et
  sans autorisation à 1440 (clair) et 375 (sombre). Non vérifié : vrai compte Gmail, appareil réel.

## Mails à répondre et assistant IA (2026-12-22)

- **Modèles EDP** : badge « Contrôle » de `Homeworks/Task.jsx` (`.interrogation-alert`) dans l'`Inbox` ; actions du
  `MessageReader` ; fenêtre « Mails non lus » pour l'accueil ; structure `.setting` des Paramètres (`DropDownMenu`,
  `TextInput`, `Button`).
- **Liste** : les mails à répondre passent en premier (date limite, puis plus récents). Badge « À répondre • Demain •
  5 min » : orange comme « prioritaire », rouge comme « Contrôle » si la date limite est atteinte.
- **Accueil** : « Mails à répondre (n) » en haut de la colonne de droite, masquée si vide, double hauteur dès deux mails.
- **Conversation** : « Pas de réponse à donner » (`MailCheckIcon`, `panel/icons.tsx`) ou « Remettre à répondre »
  (`MessagingIcon`) ; huit actions au plus, sur deux lignes de quatre sous 768px.
- **Paramètres › Assistant IA** : jamais dans l'onboarding. Le texte sur l'usage des données suit l'IA choisie, avant tout
  enregistrement ; il est daté et regroupé dans `packages/shared/src/ai.ts`.
- **Vérifié à l'écran** (API factice, Playwright) : 1440, 768, 390 et 375, thèmes clair et sombre ; IA reliée, clé refusée,
  quota épuisé. Non vérifié : appels réels aux fournisseurs, vrai compte Gmail, appareil réel.

### IA gratuite et sans clé d'OVHcloud (2026-12-31)

- **Modèle EDP** : lignes `.setting` des Paramètres, comme les autres IA ; ni nouveau composant, ni CSS. « Activer » remplace le
  champ de clé.
- **Appel par le navigateur** (`panel/ai/keyless.ts`) : la limite est par adresse IP, l'API la partagerait entre tous.
  L'API de Panel n'est appelée que deux fois pour quatre mails, et jamais pour des objectifs de révision.
- **Limites mesurées sans clé** : 2 requêtes par minute, 1000 caractères par requête (format de réponse compris), 500 jetons
  de réponse (raisonnement compris, donc désactivé). Seul `Qwen3.8-27B` les accorde ; les autres modèles essayés n'acceptent
  qu'une requête par an, contrairement à la documentation d'OVHcloud. À revérifier si l'analyse s'arrête.
- **Scaleway** : pas d'accès sans clé (401), donc absent.
- **Vérifié à l'écran** (API factice, Playwright) : Paramètres à 1440, 768, 390 et 375, clair et sombre ; Gmail et plan de
  révision à 390, avec de vrais appels à OVHcloud sous la CSP de production. Non vérifié : vrai compte Gmail, appareil réel.
- **Application Android** : même IA, avec ses propres composants (`docs/android.md`).

## Double authentification des admins et verrou du panel (2026-12-22)

- **Modèles EDP** : `A2FLogin` (fenêtre du code), `Login` (écran d'ajout imposé), `Window` (« Accès protégé »),
  `Settings` (réglage de la connexion). Composants : `Button`, `TextInput`, `CheckBox`, `Window`, `WindowsContainer`,
  `PopUp` (via `PanelModal`), `PadlockIcon`.
- **Fenêtre du code** : une seule, `panel/auth/TotpPopUp.tsx` (`TotpCodePopUp`), pour la connexion, le panel Admin et le
  réglage.
- **Écran imposé** : `TotpSetupPage`, affiché par `AppShell` après la politique de confidentialité et avant l'assistant,
  avec les formulaires des Paramètres (`settings/SecurityForms.tsx`).
- **Panel verrouillé** : « Inviter quelqu'un » et « Invitations en attente » restent affichées, une seule fenêtre
  « Accès protégé » remplace les autres, et leurs données ne sont pas demandées à l'API. `WindowsContainer` d'EDP fixe
  l'ordre des fenêtres à son montage : un conteneur (clé et nom) par état.
- **Reverrouillage** : au bout de 15 minutes ou sur un refus `admin_locked` ; un brouillon d'annonce non publié est perdu.
- **Menus de rôle** : le `DropDownMenu` d'EDP donne à chaque option l'`id` de sa valeur, et `admin` existait déjà dans la
  page : choisir « Administrateur » à la souris ne faisait rien. Valeurs préfixées par le nom du menu (`RoleMenu`).
- **Vérifié à l'écran** (API factice, Playwright) : 1440, 768, 390 et 375 px, thèmes clair et sombre : écran d'ajout (avec
  et sans mot de passe, erreur), panel verrouillé et ouvert, fenêtre du code (connexion, Admin avec erreur, réglage),
  Paramètres ; aucun débordement.

## Appareils de confiance des admins (2026-12-30)

- **Modèles EDP** : `A2FLogin` (fenêtre du code, avec « Utiliser cet appareil » sous le champ), `Window` (« Accès protégé »),
  `Settings` et `Account` (liste). Composants : `Button`, `TextInput`, `Window`, `PopUp` (via `PanelModal` et `useConfirm`),
  `PadlockIcon` ; la liste reprend les cartes des méthodes de connexion (`.panel-identities`).
- **Code** : `panel/auth/trustedDevice.ts` (WebAuthn), `panel/auth/useAdminUnlock.tsx` (verrou),
  `panel/settings/TrustedDevices.tsx` (Paramètres). `vendor/edp` n'a pas changé.
- **Vérifié à l'écran** (API factice, authentificateur virtuel de Chromium) : ajout, code refusé, ouverture à l'arrivée, départ,
  passage à l'arrière-plan, demande annulée, retrait ; 1440, 768, 390 et 375 px, thèmes clair et sombre. Non vérifié : vrai
  téléphone.

## Phrases d'encouragement (2026-12-23)

- **Modèles EDP** : phrases tirées au hasard de `UpcomingAssignments`, `.no-homework-placeholder` (Cahier de textes),
  `.selected-coefficient` (Informations) et `.score-high-score` (record de streak). Du texte seul, sans nouveau composant.
- **Choix** : règles et phrases dans `edp/encouragement-phrases.ts`, sans IA ni réseau. La phrase d'un élément reste la
  même toute la journée. Note : badges d'EDP, puis au-dessus ou au-dessous de la moitié du barème.
- **Rien d'affiché** : note simulée, absence, dispense, compétence seule, jour passé, notes en cours de chargement.
- **Rendu** : `edp/encouragements.tsx`, par trois points d'extension (`NOTICE.md`).
- **Vérifié à l'écran** (API factice, Playwright) : 1440, 768, 390 et 375 px, thèmes clair et sombre.

## Objectif de moyenne par matière (2026-12-23)

- **Modèles EDP** : `GradeSimulation.jsx` (déclencheur « + » et fenêtre « Simuler une note », formulaire `#SUN-form`) et
  `SubjectExclusionTrigger.jsx`. Composants `PopUp`, `NumberInput` et `Button` ; couleurs `good` / `bad` des moyennes.
- **Calcul** : `edp/grade-goals.ts` cherche la plus petite note avec `calcAverage` d'EDP, donc avec les mêmes règles que
  la moyenne affichée. Enregistré sur 20, affiché dans le barème choisi.
- **Plusieurs contrôles** : `planGoal` prend le plus petit nombre de contrôles dont la note reste sous le seuil
  (`users.goal_max_grade`, 18 par défaut, migration `0027`), 10 au plus. Nombre fixé à la main : case et `NumberInput`
  inactif, comme « Tous les barèmes sur » des Paramètres d'EDP ; saisir un nombre coche la case.
- **Clé** : nom de la matière et année scolaire + période (`2026:A001`), car les codes de période reviennent chaque année.
- **Rendu** : `panel/grades/GradeGoals.tsx`, par un point d'extension (`NOTICE.md`). Si les objectifs ne se chargent pas,
  une notification le dit et la page reste celle d'EDP.
- **Vérifié à l'écran** (API factice, Playwright) : 1440, 768, 390 et 375 px, thèmes clair et sombre ; cibles de 44 px
  au doigt, aucun débordement.

## Paramètres en sous-menus

- **Navigation** : route `settings/:section?`, catégories dans `panel/settings/sections.ts` ; les anciennes ancres
  (`#connexions`, `#presentation`…) redirigent. Sous 768px, `settings` affiche le menu seul.
- **Modèles** : balisage et classes de `Settings.jsx`, cadre `#advanced-settings` pour chaque sous-page, dossiers de la
  Messagerie (`.folder-button`, `.selected-folder`) pour le menu, `BackArrow` / `.go-back-arrow` pour le retour.
- **Écarts voulus** : EDP n'a pas de sous-menus dans ses Paramètres. « Canal développeur » et « chargement dynamique »,
  sans effet dans Panel, sont retirés. Icônes `KeyboardIcon` et `SlidersIcon` dessinées dans `panel/icons.tsx`.
- `Settings.jsx` n'est plus rendu : à chaque mise à jour d'EDP, reporter ses nouveaux réglages dans `panel/settings/`.

## Cours dans les créneaux libres (2026-12-23)

- **Modèle EDP** : `WarningMessage` (texte rouge des formulaires d'EDP) pour « Vos cours ne sont pas pris en compte », dans
  `tasks/CoursesNotice.tsx`. Affiché dans la fenêtre « Créneaux libres », les pop-ups « Planifier » et « Planification »,
  et sous les boutons de couches de l'Agenda, avec un `Button` d'EDP (« Réessayer » ou « Paramètres »).
- **Vitesse** : les créneaux ont leurs propres routes (`/api/dashboard/today/slots`, `/week/slots`) ; l'Accueil et l'Agenda
  n'attendent pas l'emploi du temps. L'Agenda ne les demande que si la couche est affichée.
- **Cours annulé** : sa carte devient opaque quand un créneau ou un événement est dessiné dessous (`panel.css`), sinon les
  textes se mêlent.
- **Cours annulé encore dans Google Agenda** : avis sous les boutons de couches, puis fenêtre `CancelledCoursesPopUp` sur le
  modèle de « Planification » (`PopUp`, cartes de tâche, `Button` en couleur d'erreur d'EDP).
- **Vue 3 jours sur deux semaines** : les deux semaines sont chargées et réunies (événements, tâches, créneaux).
- **Vérifié à l'écran** (API factice, Playwright) : 1440, 768, 390 et 375 px, thèmes clair et sombre ; École Directe,
  Pronote, sans Google, panne, copie ancienne et session expirée ; aucun débordement.

## Temps de trajet dans l'Agenda (2026-12-23)

- **Modèles EDP** : carte `.timetable-overlay` de la grille (hachures et bordure de `.slot`, couleur et alignement de
  `.event`), fiche `BottomSheet` des cours pour le détail, ligne `.setting` pour la durée. `vendor/edp` inchangé.
- **Choix** : les trajets suivent la couche « Agenda Google », sans bouton de plus, et ne sont jamais écrits dans Google.
- **Calcul** : `apps/api/src/services/travel.ts`, route à part (`/api/dashboard/week/travel`) car il dépend des cours.
- **Au doigt** : la carte garde la hauteur de sa durée (44px la glisseraient sous l'événement voisin) ; sa zone cliquable
  déborde par un pseudo-élément (`mobile.css`).
- **Vérifié à l'écran** (API factice, Playwright) : 1440, 768, 390 et 375 px, thèmes clair et sombre ; aucun débordement.

## Cours recopiés dans Google Agenda (2027-01-01)

- **Modèle EDP** : la carte de cours de `Timetable.jsx`, seule dessinée. Aucun élément ni style ajouté ; `vendor/edp` inchangé.
- **Règle** (`tasks/course-duplicates.ts`, `domain/CourseDuplicates.kt` sur Android) : un événement Google aux heures exactes
  d'un cours est masqué tant que la couche « Cours » est affichée. Jamais une tâche planifiée. À l'heure d'un cours annulé,
  seulement l'événement reconnu comme ce cours par l'API : un autre rendez-vous peut avoir pris sa place.
- **Accueil** : « Agenda du jour » n'affiche pas les cours, donc ne masque rien.
- **Vérifié à l'écran** (API factice, Playwright) : 1440, 768, 390 et 375 px, thèmes clair et sombre ; aucun débordement.

## Envoi de messages École Directe (2026-12-23)

- **Modèles EDP** : « Modifier le dossier » de `Messaging.jsx` (`.edit-folder-tooltip`) pour « Envoyer un message »,
  actions du `MessageReader` pour « Répondre », `PopUp` pour la fenêtre, identique à celle de Gmail
  (`panel/mail/ComposePopUp.tsx`). Composants : `Tooltip`, `SendIcon`, `TextInput`, `CheckBox`, `Button`.
- **Destinataires** : liste de `CheckBox` sous un champ « Rechercher » (nom ou matière) ; pour une réponse, l'expéditeur est
  coché et placé en tête. EDP n'a pas de champ à choix multiple.
- **Pronote** : lecture seule, les deux boutons sont absents.
- **Vérifié à l'écran** (API factice, Playwright) : 1440, 768, 390 et 375, thèmes clair et sombre ; envoi, refus, réponse ;
  liste vide, en erreur et en chargement à 1000 (clair) et 375 (sombre). Non vérifié : envoi sur un vrai compte École
  Directe, appareil réel.

## Résumé de l'année dans le Profil (2026-12-26)

- **Modèles EDP** : cadre « Comportement » de `Account.jsx` (`.behavior-types`, points de chargement) pour les quatre
  chiffres, `Grade` pour la moyenne, survol de `.last-grade-wrapper` (Dernières notes) pour les liens.
- **Choix** : devoirs comptés sur 7 jours à partir d'aujourd'hui (l'API ne liste pas les jours passés), sans les tâches du
  panel ; « N/A » si le chargement échoue ; résumé masqué sans École Directe ni Pronote.
- **Corrections** : vraie date de dernière connexion (`lastLoginAt` de la session), email du compte Google relié (ligne
  masquée sinon), classe ajoutée.
- **Vérifié à l'écran** (API factice, Playwright) : 1440, 768, 390 et 375 px, thèmes clair et sombre ; survol,
  chargement, vide, erreur et compte non rattaché ; aucun débordement.
