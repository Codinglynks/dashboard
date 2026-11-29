# Chantier scaling de l'interface (état : terminé)

Reconstitué à partir de `git log` et de `apps/web/src/panel/tokens.css` (le fichier n'avait pas été créé à l'époque).
Source de vérité : `tokens.css`.

## Décisions

- **Une seule échelle, en rem.** Le CSS d'EDP est écrit pour 1rem = 10px. `postcss-pxtorem` (`rootValue: 10`,
  `vite.config.ts`) convertit ses px au build ; toute l'interface suit donc le `font-size` de `:root`.
- **`--ui-scale` adaptatif**, à la place du `zoom` d'EDP : `clamp(0.75em, 0.2em + 1.230769vh, 1em)` (facteur
  0.75 à 700px de hauteur, 1 dès ~1040px). Mobile (< 768px) : facteur 1. Repli explicite `font-size: 62.5%`
  déclaré avant le calcul adaptatif.
- **`--ui-density`** multiplie l'ensemble (futur réglage compact / normal / large).
- **Tokens** : `--font-size-12…15` avec plancher 11px (`--font-size-min`), `--space-*` (grille de 4px),
  `--radius-*`, `--icon-*`, `--control-height-*`, `--hit-target` (40px, 44px sur mobile), échelle de `--z-*`.
- **Barre de navigation** proportionnée au contenu (`panel/header.css`) : libellés à la taille du texte courant.
- **PanelModal** (`panel/ui.tsx` + `panel/floating.css`) : la PopUp d'EDP rendue dans `<body>` par un portal,
  largeur et hauteur bornées à l'écran, croix collante, bottom sheet sous 768px. Les 5 popups du panel l'utilisent.
- **Correctif notifications** (`AppShell`) : les raccourcis passaient un seul argument à `addNotification`
  d'EDP, qui déstructure le second sans défaut ; la fonction est enveloppée pour toujours passer des options.
  `vendor/edp` inchangé.
- **Styles en ligne d'EDP en px** (non convertis par pxtorem) : repris par des surcharges ciblées en fin de
  `panel.css` (`.results-container`, `.visual-demo-col`, `.message-content`, `.tabs-content-loader`).

## Suite

L'alignement des espacements et des composants du panel sur ceux d'EDP est suivi dans
[`edp-native-progress.md`](./edp-native-progress.md).
