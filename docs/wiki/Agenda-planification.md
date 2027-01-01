# Agenda et planification

[← Accueil du wiki](Home.md)

## Les couches

L'Agenda superpose jusqu'à quatre couches, à afficher ou masquer une par une. Le choix est gardé sur l'appareil.

| Couche            | Condition                                            |
| ----------------- | ---------------------------------------------------- |
| Cours             | Compte scolaire rattaché                             |
| Agenda Google     | Google Calendar connecté                             |
| Créneaux libres   | Compte scolaire rattaché ou Google Calendar connecté |
| Tâches planifiées | Toujours disponible                                  |

Avec un compte scolaire rattaché, la couche Créneaux libres est masquée au départ : la toucher pour l'afficher.

Un événement de Google Agenda qui a **exactement** les heures d'un cours est masqué : c'est ce cours, recopié. Il réapparaît
si la couche Cours est masquée, et rien n'est supprimé de Google Agenda. Une tâche planifiée reste toujours affichée. À
l'heure d'un cours annulé, seul l'événement [reconnu comme ce cours](#cours-annulés-dans-google-agenda) est masqué.

Toucher un événement ouvre son détail : on peut le **déplacer**, l'ouvrir dans Google Agenda ou, pour une tâche, la
**retirer de l'agenda**. Une séance de révision se déplace et se supprime au même endroit, avec ou sans Google. Seul le calendrier Google principal est pris en compte. Les événements sur la journée entière ne
sont pas dessinés dans la grille.

## Comment sont calculés les créneaux libres

Panel part de la journée définie dans **Paramètres → Temps libre**, puis retire :

1. les jours sans créneau libre ;
2. la pause déjeuner et les autres pauses ;
3. les cours d'École Directe ou de Pronote de l'élève sélectionné ;
4. les plages occupées dans Google Agenda, s'il est connecté ;
5. le temps de trajet vers un autre lieu ;
6. les séances à faire des [plans de révision](Cahier-de-texte-taches.md#réviser-avant-un-contrôle) ;
7. les créneaux plus courts que la durée minimale.

Un **cours annulé** libère son créneau et une heure de **permanence** compte comme du temps libre. Un cours présent aussi
dans Google Agenda n'est retiré qu'une fois.

### Temps de trajet

Quand un événement de Google Agenda a un lieu différent du précédent, Panel prévoit **30 minutes de trajet** avant, et
autant après le dernier de la journée. Un cours qui précède ou suit compte comme un autre lieu. La durée se règle dans
**Paramètres → Temps libre** (0 pour aucun trajet).

- Les trajets s'affichent en hachuré dans l'Agenda, avec la couche Agenda Google. Rien n'est ajouté dans Google Agenda.
- S'il y a moins de temps entre deux événements, le trajet est raccourci.
- Sont ignorés : les événements sans lieu, sur la journée entière, refusés ou marqués « Disponible », les liens de
  visioconférence et les simples salles (« Salle 204 »).

### Cours annulés dans Google Agenda

Si un cours annulé figure aussi dans Google Agenda, Panel ignore cet événement dans les créneaux libres et l'Agenda
affiche « 1 cours annulé est encore dans Google Agenda ». **Voir** ouvre la liste, puis **Supprimer** ou **Tout supprimer**
l'efface de Google Agenda, où il reste 30 jours dans la corbeille. Panel ne supprime jamais rien sans cette validation.

L'événement est reconnu s'il a exactement les heures du cours et si son titre contient la matière ou son sigle
(« Maths », « SVT »). Rien n'est proposé si l'emploi du temps est indisponible ou date de plus de 24 heures.

### Si l'emploi du temps est indisponible

- **Copie de moins de 24 heures** : elle est utilisée, sans message.
- **Copie de 1 à 7 jours** : elle est utilisée, et Panel indique sa date.
- **Aucune copie, ou session expirée** : les créneaux restent affichés avec « Vos cours ne sont pas pris en compte » et la
  raison. Vérifier son emploi du temps avant de planifier.

Par défaut : journée de 8 h à 19 h, déjeuner de 12 h à 13 h 30, créneau d'au moins 30 minutes, trajet de 30 minutes, fuseau Europe/Paris.

## Planifier une tâche

Google Calendar doit être connecté.

1. Sur la tâche ou le devoir, choisir **Planifier**.
2. Régler la durée (5 à 480 minutes).
3. Choisir un créneau des 7 prochains jours et, si besoin, l'heure de début.
4. Valider avec **Ajouter à l'agenda**.

Panel vérifie une dernière fois que le créneau est libre, cours compris, puis crée l'événement dans Google Agenda. Il ne crée jamais
d'événement sans cette validation.

## Laisser Panel proposer

Dans l'Agenda, **Proposer des créneaux** cherche une place pour chaque tâche ouverte non planifiée, sur 7 jours.

- **Ordre** : priorité, puis échéance la plus proche, puis ancienneté.
- **Choix** : le premier créneau assez long, avant l'échéance si elle n'est pas dépassée.
- **Durée** : la durée estimée, ou 60 minutes si elle est absente.

Chaque proposition s'accepte séparément. Une tâche plus longue que le plus long créneau n'est pas découpée : elle est
signalée comme non planifiée, avec la raison.
