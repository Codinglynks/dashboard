# Wiki de Panel

Panel est un tableau de bord personnel, sur invitation. Il réunit au même endroit les **tâches**, l'**agenda Google**, les
**mails Gmail** et les données scolaires d'**École Directe** ou de **Pronote** (cahier de texte, notes, emploi du temps,
messagerie). Il calcule aussi les **créneaux libres** et propose des horaires pour les tâches.

Son interface reprend celle d'[Ecole Directe Plus](https://github.com/Magic-Fish-Labs/Ecole-Directe-Plus) (licence MIT).
Panel n'est affilié ni à ses auteurs, ni à École Directe, ni à Pronote, ni à Google.

## Utiliser Panel

| Page                                                   | Contenu                                                           |
| ------------------------------------------------------ | ----------------------------------------------------------------- |
| [Prise en main](Prise-en-main.md)                      | Créer son compte, se connecter, découvrir les pages, raccourcis   |
| [Cahier de texte et tâches](Cahier-de-texte-taches.md) | Devoirs, tâches, tâches liées à un devoir                         |
| [Agenda et planification](Agenda-planification.md)     | Couches de l'agenda, créneaux libres, planifier une tâche         |
| [Notes et messagerie](Notes-messagerie.md)             | Notes, messagerie scolaire, Gmail                                 |
| [Paramètres](Parametres.md)                            | Affichage, connexions, temps libre, sécurité                      |
| [Mobile et hors ligne](Mobile-hors-ligne.md)           | Barre du bas, gestes, consultation sans connexion                 |
| [Dépannage](Depannage.md)                              | Problèmes courants, côté utilisateur, administrateur et hébergeur |

## Administrer une instance

| Page                                | Contenu                                                              |
| ----------------------------------- | -------------------------------------------------------------------- |
| [Administration](Administration.md) | Comptes, invitations, annonces, journaux, synchronisations           |
| [Installation](Installation.md)     | Mettre Panel en ligne sur Cloudflare, premier administrateur         |
| [Configuration](Configuration.md)   | Variables, secrets, tâches planifiées, fonctions à activer ou couper |
| [Sécurité](Securite.md)             | Protection des comptes, chiffrement, durées de conservation          |

## Développer

| Page                                  | Contenu                                                     |
| ------------------------------------- | ----------------------------------------------------------- |
| [Architecture](Architecture.md)       | Composants, organisation du code, circulation des données   |
| [API](API.md)                         | Règles communes et liste des routes                         |
| [Base de données](Base-de-donnees.md) | Tables et migrations                                        |
| [Développement](Developpement.md)     | Lancer en local, API factice, tests, règles de contribution |

> Avant toute modification du code, lire [`AGENTS.md`](../../AGENTS.md) : ses règles sont obligatoires, en particulier
> l'interface 100 % native Ecole Directe Plus.
