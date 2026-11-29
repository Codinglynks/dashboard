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
| 3. Administration | Inviter, Invitations, Comptes, journaux, lien de mot de passe | fait (vérifié 1440 / 768 / 375) |
| 3b. Accueil | `DashboardPage` | fait |
| 4. Mail, Paramètres, Compte | `GmailView`, `PanelSettings`, `EdLinkForm`, `AccountPage` | fait |
| 5. Connexion / auth | `LoginPage`, `AccountForms` (auth.css sur `--edp-*`) | fait (à vérifier visuellement) |
| 6. Popups | `PanelModal` (largeur 425px / 600px, mobile) | à faire |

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

(à compléter en fin de chantier)
