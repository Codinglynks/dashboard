# Paramètres

[← Accueil du wiki](Home.md)

## Affichage

En haut de la page se trouvent les réglages d'Ecole Directe Plus : thème, mode d'affichage, barème commun des notes, police
Luciole, filtres (sépia, contraste élevé, noir et blanc), agencement des fenêtres. Ils sont propres à l'appareil.

## Présentation et préférences

| Réglage                     | Portée   | Détail                                                           |
| --------------------------- | -------- | ---------------------------------------------------------------- |
| Densité de l'interface      | Appareil | Compact, Normal ou Large                                         |
| Glisser une carte           | Appareil | Écrans tactiles : glisser vers la droite pour marquer comme fait |
| Page d'accueil              | Compte   | Page ouverte au lancement                                        |
| Présentation, visite guidée | —        | Boutons pour les revoir                                          |

## Connexions

### Google

Chaque fonction s'autorise séparément : Google Calendar, Gmail (lecture), Gmail (envoi), Gmail (modification).
**Révoquer** retire l'accès à Calendar et Gmail.

### Assistant IA

Facultatif, et affiché seulement si Gmail est disponible sur l'instance. Reliez Claude, OpenAI, Gemini ou Mistral avec
**votre propre clé API** : l'IA repère les mails qui attendent une réponse, le temps nécessaire et la date limite (voir
[Notes et messagerie](Notes-messagerie)). L'usage est facturé sur votre compte chez le fournisseur.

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
(10 à 240 minutes), déjeuner, autres pauses (6 au plus) et jours sans créneau libre. Voir
[Agenda et planification](Agenda-planification.md).

## Compte et sécurité

- **Photo et nom affiché.**
- **Déconnecter mes autres appareils.**
- **Mot de passe** : le créer ou le changer.
- **Double authentification (TOTP)** : un code à 6 chiffres, avec une application comme Aegis, 1Password ou Google
  Authenticator. Elle demande un mot de passe Panel et est obligatoire pour les administrateurs. Il n'y a pas de codes de
  secours : en cas de perte du téléphone, voir [Dépannage](Depannage.md#téléphone-perdu-double-authentification).

## Détacher un compte

Les méthodes de connexion se détachent depuis la page **Compte**, et Pronote depuis les Paramètres. Les données qui en
venaient sont alors supprimées du serveur. La dernière méthode de connexion ne peut pas être détachée.

La suppression complète du compte se demande à l'administrateur.
