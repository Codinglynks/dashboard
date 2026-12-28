# AGENTS.md

> [!IMPORTANT]
> **CE FICHIER EST OBLIGATOIRE. TOUT AGENT (Claude, Codex, Copilot, Cursor, etc.) ET TOUTE PERSONNE QUI MODIFIE CE
> DÉPÔT DOIT LE LIRE EN ENTIER AVANT DE COMMENCER ET LE RESPECTER À LA LETTRE.**
>
> Ces règles **priment sur les habitudes par défaut de l'agent**. Un travail qui ne les respecte pas est considéré
> comme **non terminé**, même s'il « fonctionne », et doit être repris.

> [!CAUTION]
> **🛑 RÈGLE N°1 : NON NÉGOCIABLE, SANS EXCEPTION, SANS CONTOURNEMENT.**
>
> **TOUT CE QUI EST VISIBLE DANS L'INTERFACE DOIT ÊTRE 100 % NATIF ECOLE DIRECTE PLUS.**
>
> - Cette règle s'applique à **CHAQUE** modification, **même minuscule** (un libellé, une marge, une icône, un
>   message d'erreur, un correctif « rapide »), et à **CHAQUE** tâche, quelle que soit sa formulation.
> - Elle est **vérifiée à CHAQUE FOIS**, avant de rendre le travail, selon la
>   [procédure obligatoire du § 1](#vérification-obligatoire-de-la-règle-n1-à-chaque-fois). **Jamais « plus tard »,
>   jamais « en passant », jamais « par habitude ».**
> - **Aucune contrainte (délai, simplicité, taille du changement, tests qui passent, demande vague) ne justifie de la
>   contourner.** Rendre un travail qui ne la respecte pas, c'est rendre un travail **faux**.
> - **En cas de doute ou de conflit apparent avec une demande : NE PAS trancher seul en faveur d'un rendu non natif.
>   S'arrêter et poser la question.** Le choix par défaut est TOUJOURS le rendu natif EDP.

> [!NOTE]
> **DEUX EXCEPTIONS SEULEMENT : `apps/android` et `apps/ios`.** Ces applications sont natives. Leur référence est
> **Material 3 Expressive** (Material You) pour Android, et **l'interface native d'Apple** (SwiftUI, Liquid Glass) pour iOS, pas
> EDP. Ces exceptions ont été demandées et **ne s'étendent à rien d'autre** : le site, y compris affiché sur un téléphone, reste
> 100 % EDP. Règles des applications : [§ 8](#8-application-android-appsandroid) et [§ 9](#9-application-ios-appsios).

Le projet s'appelle **Panel** ; son interface est celle
d'[Ecole Directe Plus](https://github.com/Magic-Fish-Labs/Ecole-Directe-Plus) (EDP, MIT).

## LES TROIS PRIORITÉS ABSOLUES

1. **L'INTERFACE DOIT ÊTRE 100 % NATIVE EDP. TOUJOURS. SANS EXCEPTION.** Rien ne doit trahir qu'un écran, un bouton,
   un texte ou une animation a été ajouté par Panel. **Elle passe AVANT toutes les autres règles et AVANT la
   rapidité de livraison.** → [§ 1](#1-priorité-n1--une-interface-native-ecole-directe-plus)
2. **LA VERSION MOBILE DOIT FONCTIONNER.** Toute fonctionnalité doit être utilisable au doigt sur un téléphone
   (375 px de large), pas seulement « s'afficher ». → [§ 2](#2-priorité-n2--une-version-mobile-réellement-fonctionnelle)
3. **NE PAS TOUCHER À `vendor/edp/`** sauf impossibilité réelle, et alors de façon minimale et documentée.
   → [§ 5](#5-limiter-au-maximum-les-modifications-de-vendoredp)

---

## 0. Avant de commencer : lire la carte du dépôt

**Ne pas coder à l'aveugle.** Avant toute modification, lire les fichiers qui expliquent comment le projet est
structuré :

| Fichier                                                                      | Ce qu'il explique                                                                                                                   |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| [`README.md`](README.md) (§ « Structure » et § 8)                            | Architecture générale (API Hono / D1, frontend React + Vite, relais École Directe), routes du frontend, développement local         |
| [`docs/edp-refonte.md`](docs/edp-refonte.md)                                 | **Comment le frontend est bâti sur EDP** : plan de la refonte, rôle de `vendor/edp`, `edp/` et `panel/`                             |
| [`apps/web/src/vendor/edp/NOTICE.md`](apps/web/src/vendor/edp/NOTICE.md)     | Ce qui a été repris d'EDP, ce qui ne l'a pas été, **liste des modifications et points d'extension** déjà présents dans `vendor/edp` |
| [`docs/edp-native-progress.md`](docs/edp-native-progress.md)                 | Comment les pages du panel ont été rendues « natives EDP » et les écarts volontaires                                                |
| [`docs/mobile-progress.md`](docs/mobile-progress.md)                         | **Décisions de la version mobile** : seuils, barre du bas, gestes, zones tactiles, clavier                                          |
| [`docs/travail-progress.md`](docs/travail-progress.md)                       | Intégration des tâches dans le Cahier de textes natif d'EDP                                                                         |
| [`docs/onboarding-progress.md`](docs/onboarding-progress.md)                 | Onboarding au premier login (style natif EDP)                                                                                       |
| [`docs/scaling-progress.md`](docs/scaling-progress.md) et `panel/tokens.css` | Échelle de l'interface (rem, `--ui-scale`, densité) et tokens de design                                                             |

Repères dans le code :

```
apps/web/src/
  vendor/edp/            code d'EDP repris tel quel (NE PAS MODIFIER, voir § 5)
    App.css                thèmes clair/sombre, variables CSS, styles globaux : LA référence visuelle
    components/app/        pages d'EDP : Header, Dashboard, Grades, Homeworks, Timetable, Messaging, Settings, Account
    components/generic/    composants génériques : Window, Button, PopUp, BottomSheet, Tabs, Tooltip, TextInput…
    components/graphics/   icônes d'EDP
  edp/                   couche qui fait tourner EDP avec les données de Panel
    components.ts          ré-export typé des composants d'EDP : TOUJOURS importer depuis ici
    EdpProvider.tsx        valeurs du contexte d'EDP (AppContext) fournies par le panel
    data.ts                seul module qui parle à /api/ecoledirecte/*
    adapter.ts, tasks-adapter.ts, taskFooter.tsx   adaptateurs et points d'extension
  panel/                 code propre à Panel, écrit « à la manière d'EDP »
    tokens.css             échelle et tokens de design (complète App.css)
    mobile.css             surcharges tactiles et mise en page mobile
    mobile/                barre de navigation mobile, gestes, clavier, tirer pour rafraîchir
    pages/                 pages du panel (agenda, admin, réglages…)
    tasks/, mail/, settings/, onboarding/, auth/, offline/   fonctionnalités du panel
    icons.tsx              icônes complémentaires, dans le style d'EDP
apps/web/scripts/mock-api.mjs   API factice pour développer et vérifier l'interface sans backend
apps/api/                backend Hono + D1 (ses propres conventions)
apps/android/            application Android native, Material 3 (§ 8 et docs/android.md)
apps/ios/                application iOS native, SwiftUI et Liquid Glass (§ 9 et docs/ios.md)
packages/shared/         schémas zod et types partagés
```

---

## 1. PRIORITÉ N°1 : UNE INTERFACE NATIVE ECOLE DIRECTE PLUS

> [!CAUTION]
> **C'EST LA RÈGLE LA PLUS IMPORTANTE DU DÉPÔT.** Chaque ajout ou modification doit ressembler **à l'identique** à
> une fonctionnalité native d'Ecole Directe Plus. Personne (utilisateur ou développeur d'EDP) ne doit pouvoir
> deviner ce qui a été ajouté par Panel : **mêmes composants, mêmes classes, mêmes variables, mêmes animations, même
> ton, même structure de code.**

**Test obligatoire avant de rendre un travail :** _« Est-ce que l'équipe d'EDP aurait pu livrer exactement ça dans
son dépôt ? »_ **Si la réponse est non, REFAIRE.** Une fonctionnalité de Panel (tâches, agenda, Gmail, admin…) qui a
l'air « rapportée », « collée » ou « d'un autre site » est un **défaut bloquant**, au même titre qu'un bug.

> [!WARNING]
> **CETTE RÈGLE NE SE CONTOURNE JAMAIS.** Il n'existe **aucun** cas où un agent peut décider seul qu'un rendu
> « à peu près » natif, « provisoire » ou « suffisant pour l'instant » est acceptable. Un rendu non natif n'est
> **jamais** un compromis acceptable : c'est un **bug**, et le travail **n'est pas terminé**.

### Justifications REFUSÉES

Aucune de ces raisons ne permet de s'écarter du rendu natif EDP. Si l'une d'elles vous vient à l'esprit, c'est le
signe qu'il faut **revenir à EDP**, pas s'en écarter :

- ❌ « C'est un petit changement, ça ne se verra pas. » → **Tout se voit. Même un détail doit être natif.**
- ❌ « Le composant d'EDP ne fait pas exactement ce qu'il faut, je crée le mien. » → **Composer, surcharger depuis le
  panel ou utiliser un point d'extension** (§ 4). Créer son propre composant visuel est interdit.
- ❌ « C'est plus rapide / plus simple d'écrire mon propre CSS. » → **La rapidité ne prime jamais sur la règle n°1.**
- ❌ « Je n'ai pas trouvé d'équivalent dans EDP. » → **Chercher encore** (`vendor/edp/`, dépôt d'EDP), prendre
  l'élément **le plus proche** et le reproduire ; si vraiment rien n'existe, **demander** avant d'inventer.
- ❌ « Les tests et `pnpm run check` passent. » → **Les tests ne vérifient pas le rendu. Il faut regarder.**
- ❌ « Je corrigerai le style plus tard. » / « C'est provisoire. » → **Il n'y a pas de plus tard. Livrer natif
  maintenant.**
- ❌ « La demande ne parlait pas du style. » → **La règle n°1 s'applique à toute demande, qu'elle le dise ou non.**
- ❌ « Je n'ai pas pu lancer l'interface pour vérifier. » → **Alors le travail n'est pas vérifié** : le dire
  explicitement, ne jamais l'annoncer comme terminé.

### Vérification obligatoire de la règle n°1, À CHAQUE FOIS

**Avant de rendre TOUT travail qui touche l'interface (même d'une seule ligne), suivre CES ÉTAPES, dans l'ordre,
sans en sauter aucune :**

1. **Référence EDP identifiée** : nommer l'écran ou le composant d'EDP (fichier dans `vendor/edp/` ou dans le dépôt
   d'EDP) qui sert de modèle. **Pas de modèle identifié = pas de code.**
2. **Composants** : tout élément visible vient des composants d'EDP importés via `edp/components.ts`, ou en
   réutilise exactement les classes. **Zéro** bouton, fenêtre, pop-up, carte, champ ou badge « maison ».
3. **Valeurs visuelles** : relire le diff CSS. **Aucune** couleur, ombre, rayon, taille de police ou espacement en
   dur si une variable existe (`vendor/edp/App.css`, `panel/tokens.css`).
4. **Contrôle visuel réel** : lancer l'interface (API factice `apps/web/scripts/mock-api.mjs` ou
   `apps/web/scripts/e2e-flows.mjs`) et **regarder** le résultat, côte à côte avec l'écran d'EDP le plus proche, en
   **thème clair ET sombre**, en **1440 px ET 375/390/768 px**.
5. **États** : survol, focus, désactivé, chargement, vide et erreur sont identiques à ceux d'EDP.
6. **Textes** : français, vocabulaire et ton d'EDP, pas d'emoji décoratif.
7. **Test final** : _« Un utilisateur ou un développeur d'EDP pourrait-il deviner que ceci a été ajouté par
   Panel ? »_ **Si oui, ou si vous hésitez : REFAIRE, puis recommencer la vérification à l'étape 1.**

**Dans le message final rendu à l'utilisateur, l'agent DOIT indiquer explicitement** : le modèle EDP suivi, les
composants d'EDP utilisés, et les thèmes et largeurs effectivement vérifiés à l'écran. **Si une étape n'a pas pu
être faite, le dire clairement** ; ne jamais affirmer que l'interface est native sans l'avoir regardée.

### Ce qui est INTERDIT

- ❌ Créer son propre bouton, sa propre fenêtre, sa propre pop-up, sa propre carte ou son propre champ alors qu'EDP
  en a un.
- ❌ Écrire en dur une couleur, une ombre, un `border-radius`, une `font-size` ou un espacement si une variable
  existe dans `vendor/edp/App.css` ou `panel/tokens.css`.
- ❌ Utiliser une autre police qu'Inter ou Luciole, une bibliothèque d'UI, un framework CSS, du CSS-in-JS, une
  ressource externe (CDN, Google Fonts, images distantes…).
- ❌ Inventer un style « moderne » ou « à soi » : dégradés, glassmorphism, ombres, arrondis ou animations qu'EDP
  n'utilise pas.
- ❌ Livrer un élément qui n'a été vu que dans un seul thème ou une seule taille d'écran.
- ❌ Ajouter des emoji décoratifs dans l'interface, ou un ton différent de celui d'EDP.

### Ce qui est OBLIGATOIRE

- ✅ **Partir d'EDP** : avant de créer un écran ou un composant, **regarder comment EDP fait la même chose** (ou la
  chose la plus proche) dans `apps/web/src/vendor/edp/` ou dans
  <https://github.com/Magic-Fish-Labs/Ecole-Directe-Plus>, et **le reproduire**.
- ✅ **Composants d'EDP** (`Button`, `Window`, `PopUp`, `BottomSheet`, `Tabs`, `Tooltip`, `TextInput`,
  `ToggleSwitch`, `DropDownMenu`, etc.), importés via **`apps/web/src/edp/components.ts`**.
- ✅ **Couleurs, ombres, rayons, espacements, typographie** : uniquement les variables CSS d'EDP
  (`vendor/edp/App.css`) et les tokens de `panel/tokens.css`.
- ✅ **Thèmes clair ET sombre** : tout nouvel élément est vérifié dans les deux.
- ✅ **Icônes** : celles d'EDP (`vendor/edp/components/graphics/`) ou, à défaut, `panel/icons.tsx` dans le même
  style (trait, tailles, `currentColor`).
- ✅ **Comportement** : mêmes animations, transitions et états qu'EDP (survol, focus, désactivé, chargement, vide,
  erreur). Les `:hover` passent par le plugin `postcss-hover-media` du projet (pas de survol sur tactile).
- ✅ **Données** : une note, un devoir, un message ou une tâche s'affichent avec les mêmes composants et classes que
  les éléments équivalents d'EDP. Les éléments propres à Panel (tâches, agenda, Gmail) **réutilisent les cartes,
  badges et fenêtres d'EDP** au lieu de créer les leurs.
- ✅ **Textes** : français, ton et vocabulaire d'EDP/École Directe (« Cahier de textes », « Devoirs », « Notes »…),
  tutoiement/vouvoiement comme dans EDP.
- ✅ **Échelle** : les `px` du CSS d'EDP sont convertis en rem au build ; en CSS du panel, suivre la même convention
  (voir l'en-tête de `panel/tokens.css`).
- ✅ **Identité** : on garde le nom, le logo et la mascotte de Panel (ni logo, ni mascotte, ni lien d'EDP). Aucune
  requête vers les serveurs d'EDP ou vers un service externe.

---

## 2. PRIORITÉ N°2 : UNE VERSION MOBILE RÉELLEMENT FONCTIONNELLE

> [!IMPORTANT]
> **TOUTE FONCTIONNALITÉ DOIT MARCHER SUR MOBILE.** Il ne suffit pas que la page « s'affiche » sur un petit écran :
> on doit pouvoir **tout faire au doigt** (lire, créer, modifier, supprimer, naviguer, fermer) sur un téléphone.
> Une fonctionnalité utilisable seulement sur desktop est **incomplète**.

Les décisions déjà prises sont décrites dans [`docs/mobile-progress.md`](docs/mobile-progress.md) ; les suivre.

- **Construire le mobile comme EDP** : bottom sheets (`BottomSheet`) à la place des pop-ups quand EDP le fait,
  navigation mobile existante (`panel/mobile/MobileNav.tsx`), carrousel du Cahier de textes, etc.
- **Seuils** (ne pas en inventer d'autres) :
  - `max-width: 767.98px` pour la mise en page mobile (colonne unique, barre du bas à libellés) ;
  - `max-width: 869px` : seuil d'EDP pour sa barre du bas à icônes ;
  - `pointer: coarse` pour ce qui concerne le doigt, `hover: hover` pour le survol.
- **Tactile** : zones de toucher d'au moins **44 px**, pas d'action accessible uniquement au survol, pas de
  raccourci clavier comme seul moyen d'agir, champs en 16 px (pas de zoom iOS), `inputmode`/`enterkeyhint` adaptés.
- **Aucun débordement horizontal**, aucun texte coupé ou chevauché, aucun bouton hors de l'écran ou caché par la
  barre du bas, le clavier virtuel ou les zones de sécurité (`safe-area-inset-*`).
- **Surcharges tactiles** dans `panel/mobile.css` (ou le CSS du composant), **jamais** dans `vendor/edp/`.
- **Le desktop ne doit pas régresser** : une adaptation mobile ne change pas le rendu desktop.
- **Vérifier** à **375, 390 et 768 px** de large (et en 1440 px pour le desktop), en thème clair et sombre, avec
  l'API factice (`apps/web/scripts/mock-api.mjs`) ou les scénarios de `apps/web/scripts/e2e-flows.mjs`.

---

## 3. Écrire comme si le code venait de l'équipe d'Ecole Directe Plus

Chaque modification doit se lire comme si elle avait été écrite par l'équipe d'EDP.

- **Imiter le style existant** du fichier et du dossier voisin : nommage (composants en PascalCase, un dossier par
  composant avec son `.jsx` et son `.css` du même nom), structure des composants, hooks, gestion d'état et
  contexte (`AppContext`), organisation du CSS (un fichier par composant, classes en kebab-case, variables CSS).
- **Même niveau de détail** : pas de sur-ingénierie, pas d'abstraction que EDP n'aurait pas faite, pas de
  commentaire superflu. Commentaires courts, en français, seulement quand le « pourquoi » n'est pas évident.
- **Mêmes patterns** : ne pas introduire de nouvelle bibliothèque, de nouveau gestionnaire d'état, de CSS-in-JS ou
  de framework CSS. Utiliser ce que EDP utilise déjà (React, React Router, Chart.js, etc.).
- **Qualité** : code accessible (rôles, labels, focus clavier), pas d'`any` gratuit côté TypeScript du panel, pas de
  `console.log` oublié.

## 4. Où mettre un changement

1. **Créer un fichier dans `apps/web/src/panel/` ou `apps/web/src/edp/`** (nouvelle page, nouveau composant,
   adaptateur) qui compose les composants d'EDP.
2. **Surcharger depuis le panel** : CSS dans `panel/*.css` ou `panel/tokens.css`, props et slots passés aux
   composants d'EDP, valeurs fournies par `edp/EdpProvider.tsx` dans le contexte, adaptateurs
   (`edp/adapter.ts`, `edp/tasks-adapter.ts`).
3. **Utiliser les points d'extension déjà ajoutés** (listés dans `NOTICE.md` : `renderPanelTaskFooter`,
   `notebookHeaderActions`, `task.panelBadge`, etc.) avant d'en créer de nouveaux.
4. **En dernier recours seulement**, modifier `vendor/edp/` (voir § 5).

## 5. Limiter au maximum les modifications de `vendor/edp`

`apps/web/src/vendor/edp/` est du code d'EDP repris tel quel. **Ne pas le modifier sauf si c'est vraiment
impossible autrement**, afin de pouvoir resynchroniser avec EDP sans conflit. Si c'est inévitable :

- le changement doit être **minimal** (quelques lignes, idéalement un simple point d'extension : une prop, un appel
  au contexte) et jamais une réécriture de composant ;
- le marquer par un commentaire `Panel : …` ;
- le **documenter dans `vendor/edp/NOTICE.md`** (fichier, raison, ce qu'il faut réappliquer lors d'une mise à jour
  d'EDP) ;
- si possible, mettre la logique dans un nouveau fichier du panel et ne laisser dans `vendor/` que l'appel.

**Ne jamais** : reformater ou « nettoyer » du code de `vendor/edp/`, renommer ou déplacer ses fichiers, y ajouter des
types, y corriger du style. `vendor/edp/` est exclu de Prettier et d'ESLint volontairement. Ne pas supprimer
`LICENSE.md` ni `NOTICE.md` ; la licence MIT d'EDP et la mention d'origine doivent rester intactes.

## 6. Commandes et vérifications

```bash
pnpm install
pnpm run check      # format:check + lint + lint:edp + typecheck + tests
pnpm run lint:edp  # règle n°1 : aucune valeur visuelle en dur ajoutée dans panel/ (base : scripts/edp-native-baseline.json)
pnpm run format     # Prettier (singleQuote, semi, printWidth 100, trailingComma all)
```

- Le backend (`apps/api`) suit ses propres conventions (Hono, zod, D1) ; les schémas partagés vont dans
  `packages/shared`.

### CHECK-LIST OBLIGATOIRE AVANT DE RENDRE UN TRAVAIL

> [!CAUTION]
> **Les deux premières cases (règle n°1) sont BLOQUANTES.** Si l'une n'est pas cochée, le travail **n'est pas
> terminé** et ne doit **pas** être présenté comme tel, quel que soit l'état des autres cases.

- [ ] **RÈGLE N°1 : rendu natif EDP** : composants, classes et variables d'EDP ; aucune valeur visuelle en dur ;
      « l'équipe d'EDP aurait pu livrer exactement ça ».
- [ ] **RÈGLE N°1 : les 7 étapes de la
      [vérification obligatoire](#vérification-obligatoire-de-la-règle-n1-à-chaque-fois)** ont été suivies, et le
      message final indique le modèle EDP suivi et ce qui a été vérifié à l'écran.
- [ ] `pnpm run check` passe.
- [ ] **Thème clair ET thème sombre** vérifiés visuellement.
- [ ] **Desktop ET mobile** vérifiés visuellement (375/390/768 px et 1440 px) ; **sur mobile tout est utilisable au
      doigt**, sans débordement ni élément caché.
- [ ] États vide, chargement et erreur traités comme dans EDP.
- [ ] `vendor/edp/` inchangé, ou modification minimale marquée `Panel : …` et documentée dans `NOTICE.md`.
- [ ] Le fichier de suivi concerné dans `docs/` est à jour si le chantier y est décrit.

## 7. Git

- **Identité : tous les commits sont faits sous l'identité Git du propriétaire du dépôt**, auteur ET committer :
  `Codinglynks <193745545+Codinglynks@users.noreply.github.com>`. Un agent ne commite jamais sous son propre nom. Vérifier
  avec `git config user.name` et `git config user.email` avant de commiter ; si l'identité est absente ou différente (session
  cloud, conteneur…), la définir pour ce dépôt seulement (`git config --local`).
- **Signature : signer chaque commit avec la clé GPG du propriétaire dès qu'elle est disponible** (`commit.gpgsign` et
  `user.signingkey` de sa configuration). Ne jamais désactiver la signature (`--no-gpg-sign`, `commit.gpgsign=false`), ni créer
  ou utiliser une autre clé. Si la clé n'est pas accessible sur la machine, le commit peut être fait sans signature, mais le
  message final doit le dire. Contrôler avec `git log -1 --format='%an <%ae> | %cn <%ce> | %G?'` (`G` = signature valide).
- **Aucune mention de Claude dans les commits** : pas de ligne `Co-Authored-By: Claude …` ni `Claude-Session: …`, même si
  l'outil les ajoute par défaut. Même règle pour tout autre agent.
- Messages de commit en français ou en anglais, courts et à l'impératif, comme l'historique du dépôt.
- Un commit = un changement cohérent ; ne pas mélanger modification de `vendor/edp/` et code du panel si on peut
  l'éviter.

## 8. Application Android (`apps/android`)

Kotlin et Jetpack Compose, sans aucune page web. Lire [`docs/android.md`](docs/android.md) avant toute modification. Les § 1, 2, 3
et 5 ne s'y appliquent pas ; à leur place :

- **Material 3 Expressive uniquement** : composants de `androidx.compose.material3`, et d'abord ceux de `ui/components`
  (`Page`, `PanelListItem`, `PanelSheet`, `PanelField`…). Aucun composant imité d'EDP ni du site.
- **Aucune couleur, forme ou police en dur** : `MaterialTheme`, et `page`/`card` de `PanelTheme.kt` pour les fonds. Les couleurs
  viennent du téléphone (Material You) ; tout doit rester lisible en clair, en sombre et avec n'importe quelle palette.
- **Icônes** : Material Symbols, dans `res/drawable/ic_*.xml`.
- **Accessibilité** : zones de toucher de 48 dp, descriptions des boutons sans texte, grande taille de police, tablette.
- **Textes** : français, mêmes mots que sur le site ; vouvoiement.
- **Mêmes données et mêmes règles que le site** : une règle modifiée dans `packages/shared` ou `apps/web` l'est aussi dans
  `domain/` (et dans celui d'iOS, § 9), puis `fixtures.mjs` et `golden.mjs` sont relancés.
- **Vérifier** : `./gradlew :app:testDebugUnitTest :app:lintDebug`, puis **regarder** les captures des écrans touchés
  (`recordRoborazziDebug`), en clair, en sombre et sur tablette. Un nouvel écran s'ajoute à `ui/Shots.kt`.

## 9. Application iOS (`apps/ios`)

Swift et SwiftUI, iPhone et iPad, iOS 26 au minimum. Lire [`docs/ios.md`](docs/ios.md) avant toute modification. Les § 1, 2, 3
et 5 ne s'y appliquent pas ; à leur place :

- **Interface native d'Apple uniquement** : composants standard de SwiftUI, et d'abord ceux de `UI/Components`. Le verre
  (Liquid Glass) est réservé à la navigation et aux commandes, jamais au contenu. Aucun composant imité d'EDP, du site ou de
  l'application Android.
- **Aucune couleur, police ou taille de texte en dur** : couleurs et styles de texte du système. Tout reste lisible en clair, en
  sombre, en contraste élevé et en très grande taille de texte.
- **Icônes** : SF Symbols.
- **Accessibilité** : zones de toucher de 44 pt, libellés VoiceOver des boutons sans texte, « Réduire les animations » et
  « Réduire la transparence » respectés, iPad.
- **Textes** : français, mêmes mots que sur le site ; vouvoiement.
- **Aucune dépendance** : seulement les bibliothèques d'Apple.
- **Mêmes données et mêmes règles que le site et l'application Android** : une règle modifiée dans `packages/shared`,
  `apps/web` ou le `domain/` d'Android l'est aussi dans `Domain/`. Les données d'essai (`fixtures.json`, `golden.json`)
  restent dans `apps/android` et ne sont pas copiées.
- **API factice uniquement** pour développer et tester : une construction d'essai ne parle jamais à la production.
- **Vérifier** : le workflow `ios.yml` compile, teste et capture les écrans sur le simulateur. **Regarder** ensuite les captures
  des écrans touchés, en clair, en sombre, sur iPhone, sur iPad et en grande taille de texte. Un nouvel écran s'ajoute à
  `PanelUITests/Shots.swift`.
