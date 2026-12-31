# Paramètres

[← Accueil du wiki](Home.md)

Les Paramètres sont rangés en sous-menus. Sur ordinateur, le menu reste à gauche ; sur téléphone, il s'affiche seul et
chaque sous-page a une flèche de retour. Chaque sous-page a son adresse (`/settings/connexions`, par exemple).

## Affichage

Thème, mode d'affichage, densité de l'interface (Compact, Normal ou Large), police Luciole, filtres (sépia, contraste
élevé, noir et blanc) et flou de la photo de profil. Ces réglages sont propres à l'appareil.

## Général

| Réglage                     | Portée   | Détail                                                            |
| --------------------------- | -------- | ----------------------------------------------------------------- |
| Page d'accueil              | Compte   | Page ouverte au lancement                                         |
| Tous les barèmes sur        | Appareil | Barème commun des notes                                           |
| Répartir un objectif        | Compte   | Note au-dessus de laquelle un objectif compte plusieurs contrôles |
| Glisser une carte           | Appareil | Écrans tactiles : glisser vers la droite pour marquer comme fait  |
| Fenêtres                    | Appareil | Permettre le réarrangement, réinitialiser l'agencement            |
| Animations                  | Appareil | Mode festif, thèmes saisonniers                                   |
| Présentation, visite guidée | —        | Boutons pour les revoir                                           |

## Notifications

**Activer les notifications sur cet appareil** se règle appareil par appareil ; le navigateur demande alors
l'autorisation. **Tester** envoie une notification d'essai. Sur iPhone et iPad, Panel doit d'abord être ajouté à l'écran
d'accueil.

Le choix des alertes vaut pour tous vos appareils :

| Alerte           | Contenu                                                     | Condition               |
| ---------------- | ----------------------------------------------------------- | ----------------------- |
| Nouvelles notes  | Matière et intitulé, jamais la note                         | École Directe rattachée |
| Nouveaux devoirs | Devoirs et contrôles ajoutés : matière et échéance          | École Directe rattachée |
| Nouveaux mails   | Mails non lus de la boîte de réception, sauf les promotions | Gmail autorisé          |
| Rappel du soir   | Contrôles, devoirs et tâches du lendemain, à partir de 18 h | —                       |

Les alertes peuvent arriver avec un peu de retard. Se déconnecter les arrête sur l'appareil.

## Connexions

### Google

Chaque fonction s'autorise séparément : Google Calendar, Gmail (lecture), Gmail (envoi), Gmail (modification).
**Révoquer** retire l'accès à Calendar et Gmail.

### Assistant IA

Facultatif, et affiché seulement si Gmail est disponible sur l'instance. Reliez Claude, OpenAI, Gemini ou Mistral avec
**votre propre clé API** : l'IA repère les mails qui attendent une réponse, le temps nécessaire et la date limite (voir
[Notes et messagerie](Notes-messagerie)). Elle peut aussi proposer un objectif à chaque séance d'un
[plan de révision](Cahier-de-texte-taches), quand vous le demandez. L'usage est facturé sur votre compte chez le fournisseur.

**OVHcloud** fait exception : gratuit, sans clé ni compte. C'est votre navigateur qui le contacte.

- Deux requêtes par minute et par adresse IP (partagées si plusieurs personnes utilisent le même réseau), 1000 caractères par
  requête : seul le début du mail ou de l'énoncé est lu.
- Les mails sont analysés un par un, seulement quand Gmail est ouvert dans Panel sur le site.
- Pas encore disponible dans l'application Android.

Pour toutes les IA :

- Sous le menu, l'usage de vos données par le fournisseur choisi, en offre gratuite et payante. À lire avant
  d'enregistrer une clé.
- **Modèle** : le modèle le plus économique est choisi par défaut.
- **Supprimer** efface la clé et les analyses.

### École Directe

- **Enregistrer le mot de passe** est facultatif et désactivé par défaut. Il permet une reconnexion automatique.
  **Oublier** l'efface.
- **Élève affiché** : pour les comptes parents.
- **Synchroniser** met à jour les notes tout de suite.
- **Se reconnecter** : à utiliser quand la session a expiré.

### Pronote

Facultatif. Il faut l'adresse de l'espace, l'identifiant, le mot de passe et le profil (Élève ou Parent). Le mot de passe
n'est jamais enregistré. Si École Directe et Pronote sont rattachés tous les deux, **École Directe est affiché**.

Ne sont pas pris en charge : la connexion par ENT, le QR code et la double authentification Pronote.

## Temps libre

Ces règles servent au calcul des créneaux libres : fuseau horaire, début et fin de journée, durée minimale d'un créneau
(10 à 240 minutes), temps de trajet (30 minutes par défaut, 0 pour aucun), déjeuner, autres pauses (6 au plus) et jours sans créneau libre. Voir
[Agenda et planification](Agenda-planification.md).

## Compte et sécurité

- **Photo et nom affiché.**
- **Méthodes de connexion** : les rattacher ou les détacher. Panel redemande le mot de passe si la connexion date de plus de 15
  minutes.
- **Déconnecter mes autres appareils.**
- **Mot de passe** : le créer ou le changer.
- **Double authentification (TOTP)** : un code à 6 chiffres, avec une application comme Aegis, 1Password ou Google
  Authenticator. Elle demande un mot de passe Panel et est obligatoire pour les administrateurs. Il n'y a pas de codes de
  secours : en cas de perte du téléphone, voir [Dépannage](Depannage.md#téléphone-perdu-double-authentification).
- **Appareils de confiance** (administrateurs) : les téléphones et tablettes Android qui ouvrent l'administration avec leur
  empreinte ou leur code de déverrouillage. L'ajout demande un code de double authentification et se fait depuis l'appareil
  lui-même, dans Chrome ou dans l'application : les deux partagent la même clé. Chaque appareil peut être retiré, depuis
  n'importe où. 10 au plus.

## Raccourcis clavier

La liste des raccourcis disponibles.

## Avancé

Mode streamer, année scolaire (expérimental) et nettoyage des préférences stockées sur l'appareil.

## Détacher un compte

Les méthodes de connexion se détachent dans **Compte et sécurité**, et Pronote dans **Connexions**. Les données qui en
venaient sont alors supprimées du serveur. La dernière méthode de connexion ne peut pas être détachée.

La suppression complète du compte se demande à l'administrateur.

## Mise à jour

Seulement dans l'[application Android](../android.md) : version installée, recherche, notes de version, progression et
option **Installer les nightly** (versions d'essai, désactivée par défaut). La décocher ne revient pas en arrière : Panel
attend la prochaine version stable plus récente.
