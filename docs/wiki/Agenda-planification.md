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

Avec un compte scolaire, la couche **Créneaux libres** est masquée au départ.

Toucher un événement ouvre son détail : on peut le **déplacer**, l'ouvrir dans Google Agenda ou, pour une tâche, la
**retirer de l'agenda**. Une séance de révision se déplace et se supprime au même endroit, avec ou sans Google. Seul le calendrier Google principal est pris en compte. Les événements sur la journée entière ne
sont pas dessinés dans la grille.

## Comment sont calculés les créneaux libres

Panel part de la journée définie dans **Paramètres → Temps libre**, puis retire :

1. les jours sans créneau libre ;
2. la pause déjeuner et les autres pauses ;
3. les cours d'École Directe ou de Pronote, sauf les cours annulés, les dispenses et les congés ;
4. les plages occupées dans Google Agenda ;
5. les séances à faire des [plans de révision](Cahier-de-texte-taches.md#réviser-avant-un-contrôle) ;
6. les créneaux plus courts que la durée minimale.

Un compte scolaire ou Google Calendar suffit. Si les deux comptes scolaires sont rattachés, seul l'emploi du temps affiché,
celui d'École Directe, compte. Une permanence n'est pas un créneau libre.

L'emploi du temps lu depuis moins d'une heure est réutilisé. Au-delà, Panel le redemande à l'établissement. S'il ne répond
pas, Panel utilise sa copie, gardée 7 jours, et le signale dans **Planifier** et **Proposer des créneaux**. **Sans copie, aucun
créneau n'est affiché** : il pourrait tomber pendant un cours. **Réessayer** relance la lecture.

Une semaine sans cours est considérée comme libre : l'établissement répond la même chose pour des vacances et pour un emploi
du temps pas encore publié.

Par défaut : journée de 8 h à 19 h, déjeuner de 12 h à 13 h 30, créneau d'au moins 30 minutes, fuseau Europe/Paris.

## Planifier une tâche

Google Calendar doit être connecté.

1. Sur la tâche ou le devoir, choisir **Planifier**.
2. Régler la durée (5 à 480 minutes).
3. Choisir un créneau des 7 prochains jours et, si besoin, l'heure de début.
4. Valider avec **Ajouter à l'agenda**.

Panel vérifie une dernière fois que le créneau est libre, dans l'emploi du temps et dans Google Agenda, puis crée l'événement dans Google Agenda. Il ne crée jamais
d'événement sans cette validation.

## Laisser Panel proposer

Dans l'Agenda, **Proposer des créneaux** cherche une place pour chaque tâche ouverte non planifiée, sur 7 jours.

- **Ordre** : priorité, puis échéance la plus proche, puis ancienneté.
- **Choix** : le premier créneau assez long, avant l'échéance si elle n'est pas dépassée.
- **Durée** : la durée estimée, ou 60 minutes si elle est absente.

Chaque proposition s'accepte séparément. Une tâche plus longue que le plus long créneau n'est pas découpée : elle est
signalée comme non planifiée, avec la raison.
