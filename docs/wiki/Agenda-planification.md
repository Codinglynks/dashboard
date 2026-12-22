# Agenda et planification

[← Accueil du wiki](Home.md)

## Les couches

L'Agenda superpose jusqu'à quatre couches, à afficher ou masquer une par une. Le choix est gardé sur l'appareil.

| Couche            | Condition                |
| ----------------- | ------------------------ |
| Cours             | Compte scolaire rattaché |
| Agenda Google     | Google Calendar connecté |
| Créneaux libres   | Google Calendar connecté |
| Tâches planifiées | Toujours disponible      |

Toucher un événement ouvre son détail : on peut le **déplacer**, l'ouvrir dans Google Agenda ou, pour une tâche, la
**retirer de l'agenda**. Seul le calendrier Google principal est pris en compte. Les événements sur la journée entière ne
sont pas dessinés dans la grille.

## Comment sont calculés les créneaux libres

Panel part de la journée définie dans **Paramètres → Temps libre**, puis retire :

1. les jours sans créneau libre ;
2. la pause déjeuner et les autres pauses ;
3. les plages occupées dans Google Agenda ;
4. les créneaux plus courts que la durée minimale.

**Les cours d'École Directe ou de Pronote ne sont pas retirés**, sauf s'ils figurent aussi dans Google Agenda.

Par défaut : journée de 8 h à 19 h, déjeuner de 12 h à 13 h 30, créneau d'au moins 30 minutes, fuseau Europe/Paris.

## Planifier une tâche

Google Calendar doit être connecté.

1. Sur la tâche ou le devoir, choisir **Planifier**.
2. Régler la durée (5 à 480 minutes).
3. Choisir un créneau des 7 prochains jours et, si besoin, l'heure de début.
4. Valider avec **Ajouter à l'agenda**.

Panel vérifie une dernière fois que le créneau est libre, puis crée l'événement dans Google Agenda. Il ne crée jamais
d'événement sans cette validation.

## Laisser Panel proposer

Dans l'Agenda, **Proposer des créneaux** cherche une place pour chaque tâche ouverte non planifiée, sur 7 jours.

- **Ordre** : priorité, puis échéance la plus proche, puis ancienneté.
- **Choix** : le premier créneau assez long, avant l'échéance si elle n'est pas dépassée.
- **Durée** : la durée estimée, ou 60 minutes si elle est absente.

Chaque proposition s'accepte séparément. Une tâche plus longue que le plus long créneau n'est pas découpée : elle est
signalée comme non planifiée, avec la raison.
