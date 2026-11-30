# AGENTS.md

Consignes pour tout agent (et toute personne) qui modifie ce dépôt. Le projet s'appelle **Panel** ; son interface
est celle d'[Ecole Directe Plus](https://github.com/Magic-Fish-Labs/Ecole-Directe-Plus) (EDP, MIT). Voir `README.md`
pour l'architecture et `apps/web/src/vendor/edp/NOTICE.md` pour ce qui a été repris d'EDP.

## 0. Objectif n°1 : que tout paraisse NATIF

**Chaque ajout ou modification doit ressembler le plus possible à une fonctionnalité native d'Ecole Directe Plus.**
Personne (utilisateur ou développeur d'EDP) ne doit pouvoir deviner ce qui a été ajouté par Panel : mêmes
composants, mêmes classes, mêmes variables, mêmes animations, même ton, même structure de code. Si une
fonctionnalité de Panel (tâches, agenda, Gmail, admin…) a l'air « rapportée », c'est un défaut à corriger.
Test à appliquer avant de rendre un travail : « Est-ce que l'équipe d'EDP aurait pu livrer exactement ça dans son
dépôt ? » Si la réponse est non, refaire.

## 1. Règle d'or : respecter la DA d'Ecole Directe Plus

Tout code qui produit de l'interface (JSX/TSX, CSS, textes, icônes, animations) **doit respecter la direction
artistique d'Ecole Directe Plus** et avoir un rendu **natif** : un visiteur ne doit pas pouvoir distinguer un écran
de Panel d'un écran d'EDP.

- **Référence** : le dépôt <https://github.com/Magic-Fish-Labs/Ecole-Directe-Plus> et le code déjà présent dans
  `apps/web/src/vendor/edp/`. Avant de créer un écran ou un composant, regarder comment EDP fait la même chose
  (ou la chose la plus proche) et le reproduire.
- **Couleurs, ombres, rayons, espacements, typographie** : n'utiliser que les variables CSS d'EDP
  (`vendor/edp/App.css`) et les tokens de `apps/web/src/panel/tokens.css`. Pas de couleur, de `box-shadow`, de
  `border-radius` ou de `font-size` écrits en dur si une variable existe. Thèmes clair **et** sombre obligatoires :
  tout nouvel élément doit être vérifié dans les deux.
- **Polices** : Inter et Luciole uniquement (déjà chargées). Aucune autre police, aucune ressource externe.
- **Composants** : réutiliser ceux d'EDP (`Button`, `Window`, `PopUp`, `BottomSheet`, `Tabs`, `Tooltip`,
  `TextInput`, `ToggleSwitch`, `DropDownMenu`, etc.), via `apps/web/src/edp/components.ts`. Ne pas réinventer un
  bouton, une fenêtre ou une pop-up.
- **Icônes** : celles d'EDP (`vendor/edp/components/graphics/`) ou, à défaut, `panel/icons.tsx` dans le même style
  (trait, tailles et `currentColor` comme EDP).
- **Comportement** : mêmes animations, mêmes transitions, mêmes états (survol, focus, désactivé, chargement, vide,
  erreur) qu'EDP. Les styles `:hover` passent par le plugin `postcss-hover-media` du projet (pas de survol sur
  tactile).
- **Responsive** : version mobile (bottom sheets, navigation mobile) construite comme celle d'EDP ; vérifier
  desktop et mobile.
- **Textes** : français, ton et vocabulaire d'EDP/École Directe (« Cahier de textes », « Devoirs », « Notes »…),
  tutoiement/vouvoiement comme dans EDP. Pas d'emoji décoratif ajouté de notre propre chef.
- **Échelle** : les `px` du CSS d'EDP sont convertis en rem au build ; en CSS du panel, suivre la même convention
  (voir l'en-tête de `panel/tokens.css`).
- **Identité** : on garde le nom, le logo et la mascotte de Panel (ni logo, ni mascotte, ni lien d'EDP). Aucune
  requête vers les serveurs d'EDP ou vers un service externe.

## 2. Écrire comme si le code venait de l'équipe d'Ecole Directe Plus

Chaque modification doit se lire comme si elle avait été écrite par l'équipe d'EDP.

- **Imiter le style existant** du fichier et du dossier voisin : nommage (composants en PascalCase, un dossier par
  composant avec son `.jsx` et son `.css` du même nom), structure des composants, hooks, gestion d'état et
  contexte (`AppContext`), organisation du CSS (un fichier par composant, classes en kebab-case, variables CSS).
- **Même niveau de détail** : pas de sur-ingénierie, pas d'abstraction que EDP n'aurait pas faite, pas de
  commentaire superflu. Commentaires courts, en français, seulement quand le « pourquoi » n'est pas évident.
- **Mêmes patterns** : ne pas introduire de nouvelle bibliothèque, de nouveau gestionnaire d'état, de CSS-in-JS ou
  de framework CSS. Utiliser ce que EDP utilise déjà (React, React Router, Chart.js, etc.).
- **Cohérence visuelle des données** : une note, un devoir, un message ou une tâche s'affichent avec les mêmes
  composants et classes que les éléments équivalents d'EDP. Les éléments propres à Panel (tâches, agenda, Gmail)
  doivent paraître natifs : réutiliser les cartes, badges et fenêtres d'EDP plutôt que créer les leurs.
- **Qualité** : code accessible (rôles, labels, focus clavier), pas d'`any` gratuit côté TypeScript du panel, pas de
  `console.log` oublié.

## 3. Limiter au maximum les modifications de `vendor/edp`

`apps/web/src/vendor/edp/` est du code d'EDP repris tel quel. **Ne pas le modifier sauf si c'est vraiment
impossible autrement**, afin de pouvoir resynchroniser avec EDP sans conflit.

Ordre de préférence pour un changement :

1. **Créer un fichier dans `apps/web/src/panel/` ou `apps/web/src/edp/`** (nouvelle page, nouveau composant,
   adaptateur) qui compose les composants d'EDP.
2. **Surcharger depuis le panel** : CSS dans `panel/*.css` ou `panel/tokens.css`, props et slots passés aux
   composants d'EDP, valeurs fournies par `edp/EdpProvider.tsx` dans le contexte, adaptateurs
   (`edp/adapter.ts`, `edp/tasks-adapter.ts`).
3. **Utiliser les points d'extension déjà ajoutés** (listés dans `NOTICE.md` : `renderPanelTaskFooter`,
   `notebookHeaderActions`, `task.panelBadge`, etc.) avant d'en créer de nouveaux.
4. **En dernier recours seulement**, modifier un fichier de `vendor/edp/` :
   - le changement doit être **minimal** (quelques lignes, idéalement un simple point d'extension : une prop,
     un appel au contexte) et jamais une réécriture de composant ;
   - le marquer par un commentaire `Panel : …` ;
   - le **documenter dans `vendor/edp/NOTICE.md`** (fichier, raison, ce qu'il faut réappliquer lors d'une mise à
     jour d'EDP) ;
   - si possible, mettre la logique dans un nouveau fichier du panel et ne laisser dans `vendor/` que l'appel.

Ne jamais : reformater ou « nettoyer » du code de `vendor/edp/`, renommer ou déplacer ses fichiers, y ajouter des
types, y corriger du style. `vendor/edp/` est exclu de Prettier et d'ESLint volontairement. Ne pas supprimer
`LICENSE.md` ni `NOTICE.md` ; la licence MIT d'EDP et la mention d'origine doivent rester intactes.

## 4. Commandes et vérifications

```bash
pnpm install
pnpm run check      # format:check + lint + typecheck + tests
pnpm run format     # Prettier (singleQuote, semi, printWidth 100, trailingComma all)
```

- Avant de rendre un travail : `pnpm run check` doit passer.
- Toute modification d'interface est vérifiée visuellement (thèmes clair et sombre, desktop et mobile), avec l'API
  factice `apps/web/scripts/mock-api.mjs` si besoin.
- Le backend (`apps/api`) suit ses propres conventions (Hono, zod, D1) ; les schémas partagés vont dans
  `packages/shared`.

## 5. Git

- Messages de commit en français ou en anglais, courts et à l'impératif, comme l'historique du dépôt.
- Un commit = un changement cohérent ; ne pas mélanger modification de `vendor/edp/` et code du panel si on peut
  l'éviter.
