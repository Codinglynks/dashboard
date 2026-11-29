# Pages du panel « natives EDP » : suivi

Objectif : chaque page et popup de `apps/web/src/panel/` doit être indiscernable d'une page native d'Ecole Directe
Plus (mêmes espacements, typographie, composants), sans changement fonctionnel et sans modifier `vendor/edp`.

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

| Panel | EDP |
|---|---|
| Contenu de fenêtre | `.upcoming-assignments-container` |
| Carte de tâche | `.task` + `.detailed-task` (+ `.task-header`, `.add-date`, `.task-content`, `.task-footer`) |
| Priorité, chips | `.interrogation-alert` |
| Cadre (Admin) | `#account .frame` |
| Barre d'onglets + actions | `Tabs` + `Button`, `.panel-toolbar` |

## Avancement

| Groupe | Pages | État |
|---|---|---|
| 1. Fondations | tokens `--edp-*`, `PanelWindowBody`, `PanelToolbar`, `PanelTextArea`, `PanelDateInput` | fait |
| 2. Tâches et Planification | `TasksWindow`, `SuggestionsWindow`, éditeur de tâche, popup Planifier | fait (vérifié 1440 / 375 ; 1920, 1280, 768 et DPR 2 : voir ci-dessous) |
| 3. Administration | Inviter, Invitations, Comptes, journaux, lien de mot de passe | à faire |
| 3b. Accueil | `DashboardPage` (utilise `.panel-list*`, `.panel-chip*`) | à faire |
| 4. Mail, Paramètres, Compte | `GmailView`, `PanelSettings`, `EdLinkForm`, `AccountPage` | à faire |
| 5. Connexion / auth | `LoginPage`, `AccountForms` | à faire |
| 6. Popups | `PanelModal` (largeur 425px / 600px, mobile) | à faire |

## Journal

- **Tâches / Planification** : cartes de tâche = `.task` + `.detailed-task` (padding 15px, bordure 3px, rayon 10px, gap 5px,
  `.task-header`, `.add-date`, `.task-content`, `.task-footer`) ; priorité = cotes d'`.interrogation-alert` ; créneaux
  = cotes de `.task-footer-button`. Barre onglets + actions : `.panel-toolbar` (container query à 56rem : actions à
  droite en fenêtre large, sous les onglets et à parts égales en fenêtre étroite ; onglets sans « … », retour à la
  ligne ; aucun défilement horizontal à 375px). Popups : 42,5rem par défaut, `wide` (60rem) pour l'éditeur et Planifier.
  Comparaison avec le Cahier de textes : les cartes du panel ne sont pas plus serrées que celles d'EDP, qui utilise le
  même gap de 5px et `line-height: normal`. `scripts/e2e-flows.mjs` : sélecteurs `.panel-task h4` et `.panel-slot`.

## Ce qui ne colle pas encore à EDP

(à compléter en fin de chantier)
