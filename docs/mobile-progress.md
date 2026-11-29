# Version mobile / tactile : suivi

Objectif : une app vraiment pensée pour le tactile, **sans rien changer au desktop**. En cas de reprise : relire ce
fichier et `git log`, puis reprendre à « Prochaine action ».

## Plan validé

| #   | Étape                                                                                                   | État    |
| --- | ------------------------------------------------------------------------------------------------------- | ------- |
| 1   | Analyse (inventaire page par page, EDP réutilisé)                                                       | fait    |
| 2   | Défilement : barres masquées, `overscroll-behavior`, `dvh`, scroll imbriqué                             | à faire |
| 3   | Navigation : barre du bas (Accueil, Cahier, Agenda, Mail, Plus) + sheet « Plus », safe-area, fenêtres   | à faire |
| 4   | Tactile : zones 44px, `:hover` sous `hover: hover`, `:active`, tap highlight, `touch-action`, sélection | à faire |
| 5   | Champs et clavier : 16px, `inputmode`/`enterkeyhint`/`autocomplete`, VisualViewport                     | à faire |
| 6   | Gestes : tirer pour rafraîchir, glisser une carte, glisser pour fermer une sheet (+ réglage)            | à faire |
| 7   | Vérification : lint, typecheck, tests, e2e mobile, captures 375/390/412/768 + 1440/1920                 | à faire |

## Décisions (validées)

- **Détection** : `@media (pointer: coarse)` pour ce qui concerne le doigt (barres masquées, 44px, `touch-action`,
  tap highlight, sélection, `:active`, champs 16px) ; `@media (hover: hover)` pour envelopper les `:hover` ;
  `max-width: 767.98px` pour la mise en page (barre du bas à libellés + « Plus », colonne unique). 767.98px = seuil
  déjà utilisé par `tokens.css` et `PanelModal`.
- **Barre du bas** : EDP en a déjà une sous 869px (icônes seules). Entre 768 et 869px on la garde telle quelle (zones
  44px + barres masquées). Sous 768px : 5 onglets fixes (Accueil, Cahier de textes, Agenda, Mail, Plus). « Mail »
  pointe vers la Messagerie ou Gmail selon ce qui est disponible.
- **Glisser une carte** : vers la droite seulement = « fait » (pas de conflit avec le carrousel horizontal du cahier).
- **Carrousel du Cahier de textes** (EDP, `.notebook-container` en scroll-snap horizontal, un `.tasks-container` par
  jour) : conservé, c'est la mise en page mobile native d'EDP. Barres masquées, `overscroll-behavior: contain`.
- Aucune modification de `vendor/edp` prévue ; tout point d'extension éventuel sera documenté dans `NOTICE.md`.
- Les surcharges tactiles vivent dans `apps/web/src/panel/mobile.css` (importé après `floating.css`, sélecteurs
  `:root …` pour battre la spécificité d'EDP).

## Journal

- **1. Analyse** : 9 pages à 390 et 768px, aucun débordement horizontal. Cibles < 44px (45 sur l'Accueil, 104 sur
  Paramètres), barres `::-webkit-scrollbar` de 20px imposées par `App.css`, ~60 `:hover` non protégés, peu
  d'`inputmode`/`enterkeyhint`, pas de `visualViewport`, aucun geste.

## Prochaine action

Étape 2 : créer `panel/mobile.css` (défilement).
