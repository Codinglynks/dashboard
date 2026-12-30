# Administration

[← Accueil du wiki](Home.md)

La page **Administration** est réservée aux administrateurs. Elle ne donne **jamais** accès aux tâches, mails, agendas ou
notes des utilisateurs.

L'[application Android](../android.md#panel-admin) propose les mêmes actions, dans **Plus › Administration**. Les invitations y ont
leur rubrique ; la version Android, le rechargement et la politique de confidentialité sont dans **Maintenance**.

## Déverrouillage

La double authentification est obligatoire pour un administrateur : tant qu'elle manque, l'application est remplacée par
l'écran qui permet de l'ajouter.

Les rubriques restent ensuite verrouillées jusqu'à la saisie d'un code, qui les ouvre pour **15 minutes**, dans la session en
cours. Seules les invitations de simples utilisateurs restent accessibles sans code. Un code ne sert qu'une fois : juste
après une connexion avec code, attendre le suivant.

Sur un **appareil de confiance** (à ajouter dans **Paramètres › Compte et sécurité**), l'empreinte ou le code de déverrouillage
du téléphone remplace le code à 6 chiffres. Il est redemandé à chaque ouverture : l'administration se referme dès qu'on la
quitte, qu'on change d'application ou au bout de 15 minutes. Si la demande est annulée, la fenêtre du code prend le relais.

## Comptes

### Inviter

**Inviter quelqu'un** : choisir le rôle, ajouter une note facultative, puis **Créer le lien (72 h)**. Le lien n'est affiché
qu'une fois et ne sert qu'une fois. Les invitations en attente peuvent être révoquées.

### Gérer

| Action                          | Effet                                                                                                |
| ------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Changer le rôle                 | Immédiat. Ferme les sessions de la personne.                                                         |
| Délier une méthode de connexion | Supprime les données liées et ferme les sessions. Impossible pour la dernière méthode.               |
| Lien de mot de passe            | Lien à usage unique, valable 24 h. **Une fois utilisé, il efface aussi la double authentification.** |
| Réinitialiser la présentation   | Relance l'assistant à la prochaine visite                                                            |
| Réafficher la confidentialité   | Redemande l'acceptation de la politique. « Réafficher à tous » vaut pour tous les comptes.           |
| Désactiver, Réactiver           | Coupe ou rétablit l'accès, sans perte de données                                                     |
| Supprimer définitivement        | Efface le compte et ses données. **Irréversible.**                                                   |

Changer le rôle d'un compte, le désactiver ou le supprimer révoque aussi les liens d'invitation qu'il avait créés.

Un administrateur ne peut ni se désactiver ni se supprimer lui-même, et le dernier administrateur actif ne peut pas perdre
son rôle.

## Annonces

Une annonce s'affiche à tous les utilisateurs à l'ouverture de Panel : un titre, un texte brut (2 000 caractères au plus), un
niveau et une expiration facultative.

| Niveau      | Comportement                                                                        |
| ----------- | ----------------------------------------------------------------------------------- |
| Information | Fenêtre à fermer, affichée une seule fois                                           |
| Important   | Identique, mais affichée avant les annonces « Information »                         |
| Urgent      | Se ferme seulement par « J'ai compris » et reste en bandeau tant qu'elle est active |

La liste indique l'état et le nombre de lectures. Une annonce se modifie, se désactive, se réactive ou se supprime.

## Journaux, Audit, Synchronisations

- **Journaux** : événements techniques (connexions, synchronisations, erreurs), avec filtres.
- **Audit** : actions des administrateurs.
- **Synchronisations** : dernier passage et statut, par utilisateur, pour École Directe et Gmail.
- **Forcer le rechargement** (onglet Synchronisations) : recharge la page de tous les appareils connectés, dans la minute.
  C'est rarement utile, car Panel se recharge déjà après chaque mise à jour.
- **Application Android** (onglet Synchronisations) : version nécessaire. Une application plus ancienne n'affiche plus que
  son écran de mise à jour ; la version doit déjà être publiée. Champ vide : toutes les versions sont acceptées.

Les journaux sont conservés 90 jours par défaut et ne contiennent ni mot de passe, ni jeton, ni contenu personnel.
