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
| 2. Tâches et Planification | `TasksWindow`, `SuggestionsWindow`, éditeur de tâche, popup Planifier | à faire |
| 3. Administration | Inviter, Invitations, Comptes, journaux, lien de mot de passe | à faire |
| 4. Mail, Paramètres, Compte | `GmailView`, `PanelSettings`, `EdLinkForm`, `AccountPage` | à faire |
| 5. Connexion / auth | `LoginPage`, `AccountForms` | à faire |
| 6. Popups | `PanelModal` (largeur 425px / 600px, mobile) | à faire |

## Ce qui ne colle pas encore à EDP

(à compléter en fin de chantier)
