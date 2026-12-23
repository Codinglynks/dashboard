# Cahier de texte et tâches

[← Accueil du wiki](Home.md)

Le Cahier de texte affiche ensemble les **devoirs** de l'établissement et les **tâches** personnelles. Il n'y a pas de page
« Tâches » séparée. Une tâche se reconnaît à la mention « par Perso ».

## Créer une tâche

Bouton **Nouvelle tâche**, en haut du Cahier de texte.

| Champ         | Détail                                                                   |
| ------------- | ------------------------------------------------------------------------ |
| Titre         | Obligatoire, 200 caractères au plus                                      |
| Description   | Facultative, 5 000 caractères au plus                                    |
| Durée estimée | En minutes, de 5 à 1 440. Utile pour la planification.                   |
| Priorité      | Basse, Normale, Haute ou Urgente. Les deux dernières affichent un badge. |
| Échéance      | Facultative. Le jour sélectionné est proposé par défaut.                 |

Une tâche sans échéance apparaît à la date du jour tant qu'elle n'est pas faite.

## Les actions d'une tâche

- **Effectué** : cocher la case. Sur téléphone, on peut aussi glisser la carte vers la droite.
- **Journée terminée** : quand tous les devoirs d'un jour à venir sont cochés, une phrase d'encouragement s'affiche sous la liste.
- **Modifier**, **Supprimer**. Un créneau déjà planifié reste dans Google Agenda : pour l'effacer aussi, choisir d'abord
  **Retirer de l'agenda**.
- **Planifier** : réserver un créneau dans Google Agenda. Voir [Agenda et planification](Agenda-planification.md).

## Les actions d'un devoir

- **Effectué** : l'état est aussi envoyé à l'établissement.
- **Contenu de séance**, **Fichiers** : quand le devoir en contient.
- **Planifier** : réserver un créneau pour ce devoir. Il reste affiché une seule fois dans le cahier.
- **Tâche liée** : créer une tâche affichée le même jour, juste après lui.
- **Réviser** (contrôle) : préparer un plan de révision.

## Réviser avant un contrôle

1. Sur le contrôle, choisir **Réviser**. Panel propose des séances de 45 minutes à J-7, J-3 et J-1, dans vos créneaux libres.
   Si le contrôle est proche, elles se resserrent sur les jours restants ; la veille, il n'y en a qu'une.
2. Régler le nombre de séances (1 à 6), leur durée (15 à 180 minutes), leur jour et leur heure, ou en **retirer**.
3. Avec une IA reliée dans les [paramètres](Parametres), **Proposer des objectifs** en donne un à chaque séance, à modifier
   ou à effacer. L'énoncé du contrôle est transmis à cette IA à ce moment-là seulement. Elle ne choisit pas les horaires.
4. **Valider**. Rien n'est enregistré avant. Si Google Calendar est connecté, les séances y sont ajoutées aussi.

Chaque séance est ensuite une carte du Cahier de texte, le jour où elle a lieu, et un bloc de l'Agenda. On peut la cocher, la
déplacer (**Modifier**, ou depuis l'Agenda) ou la **supprimer**. Le contrôle affiche l'avancement, par exemple « Révisions :
1 séance sur 3 faite », et **Réviser** rouvre le plan, avec **Supprimer le plan**.

| Situation                             | Ce que fait Panel                                                         |
| ------------------------------------- | ------------------------------------------------------------------------- |
| Pas assez de place                    | Il dit combien de séances tiennent et en propose de plus courtes          |
| Heure d'un cours ou d'un événement    | L'erreur s'affiche sous la séance, **Valider** est désactivé              |
| Emploi du temps illisible             | Aucune proposition, **Réessayer**                                         |
| Google Agenda illisible               | **Réessayer**, ou **Continuer sans Google Agenda**                        |
| Plan déjà créé (autre appareil, etc.) | C'est lui qui s'ouvre : un contrôle n'a qu'un plan                        |
| Contrôle aujourd'hui ou passé         | **Réviser** est désactivé, sauf pour revoir ou supprimer un plan existant |

Avec Google Calendar, les deux agendas restent d'accord :

- cocher, déplacer ou supprimer une séance dans Panel change son événement (« Fait : Réviser… ») ;
- la déplacer ou la supprimer dans Google Agenda la change dans Panel, à l'ouverture, dans l'Agenda ou en rafraîchissant ;
- si Google Agenda n'a pas tout reçu, Panel dit quelles séances manquent. **Réessayer** n'envoie que celles-là, sans doublon ;
- **Supprimer le plan** retire ses événements, et seulement les siens ;
- un plan créé sans Google Agenda y va avec **Ajouter à Google Agenda**, dans la fenêtre **Réviser** ;
- si Google est déconnecté, le plan reste dans Panel et les événements restent dans Google Agenda.

Avec Pronote, les contrôles viennent des évaluations de l'emploi du temps, même sans devoir dans le cahier. La case
« Effectué » d'une évaluation sans devoir reste dans Panel : Pronote n'a rien à cocher.

Si le professeur déplace ou annule le contrôle, les séances portent le badge **contrôle déplacé** ou **contrôle annulé**. **Adapter le plan** replace les séances à faire avant la nouvelle date (celles déjà faites restent) et demande de valider. Vous pouvez aussi garder le plan tel quel, ou le supprimer. Si le contrôle a disparu du cahier, Panel dit qu'il _semble_ déplacé ou annulé : vérifiez avec votre professeur.

Une séance choisie en dehors des horaires de **Temps libre** est acceptée, tant qu'elle ne tombe pas sur un cours, un événement
ou une autre séance.

## Créer une tâche depuis un mail

Dans Gmail, ouvrir une conversation puis choisir **Créer une tâche**. L'objet du mail devient le titre. Un même mail ne crée
jamais deux tâches.
