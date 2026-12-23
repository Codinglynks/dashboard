# Notes et messagerie

[← Accueil du wiki](Home.md)

## Notes

La page reprend celle d'Ecole Directe Plus : résultats par période, moyennes, graphiques, points forts et score de streak.

- **Simuler une note** : le « + » d'une matière ajoute une note fictive, pour voir son effet sur la moyenne.
- **Fixer un objectif** : la cible, à côté de l'œil, enregistre une moyenne à atteindre pour la matière et le coefficient
  des prochains contrôles. La ligne indique ensuite la note minimale à obtenir, ou que l'objectif est atteint ou
  impossible. Toucher cette ligne permet de modifier ou de supprimer l'objectif.
- **Exclure une matière** : l'œil, à côté du « + », la retire de la moyenne générale. Le choix est gardé sur l'appareil.
- **Compétences** : affichées en pastilles colorées, une par compétence.
- **Encouragements** : une phrase accompagne le score de streak et le détail d'une note. Elle change chaque jour et est choisie sur l'appareil, sans IA.

Si un seul contrôle ne suffit pas, ou demande plus de 18/20 (seuil réglable dans **Paramètres → Général**), Panel répartit
l'objectif sur plusieurs contrôles, 10 au plus : la note annoncée est à obtenir à chacun. Leur nombre s'adapte aux
nouvelles notes ; « Fixer à » permet de le choisir, jusqu'à 20. Un objectif aussi haut que le seuil est réparti seulement
quand un contrôle ne suffit pas.

L'objectif suit la moyenne affichée : coefficients, notes non comptées, barème choisi et notes simulées. Il vaut pour un
seul trimestre et se retrouve sur tous les appareils. Il est supprimé quand on détache École Directe ou Pronote.

Ces calculs restent dans Panel : rien n'est modifié dans École Directe ou Pronote.

## Messagerie de l'établissement

| Action                                   | École Directe | Pronote |
| ---------------------------------------- | ------------- | ------- |
| Lire les messages et pièces jointes      | Oui           | Oui     |
| Marquer comme non lu, archiver, déplacer | Oui           | Non     |
| Créer et gérer des dossiers              | Oui           | Non     |
| Écrire un message, répondre              | Oui           | Non     |

Ouvrir un message École Directe le marque comme lu.

**Envoyer un message** (icône à droite du titre de la liste) propose les enseignants et personnels à qui votre
établissement vous permet d'écrire : 20 destinataires au plus, texte simple, sans pièce jointe. **Répondre**, sous un
message reçu, présélectionne son expéditeur s'il fait partie de cette liste.

## Gmail

Gmail s'active en trois autorisations séparées, dans **Paramètres → Connexions** :

| Autorisation         | Permet                                                              |
| -------------------- | ------------------------------------------------------------------- |
| Gmail (lecture)      | Voir les conversations et télécharger les pièces jointes            |
| Gmail (envoi)        | Envoyer un mail et répondre                                         |
| Gmail (modification) | Archiver, changer de dossier, supprimer, marquer comme lu ou non lu |

Les libellés Gmail sont présentés comme des dossiers. La synchronisation automatique passe régulièrement ; le bouton
**Synchroniser** la force.

**Supprimer** met la conversation dans le dossier « Corbeille », sans confirmation. **Restaurer** la remet dans la boîte de
réception. Panel ne supprime rien définitivement : Gmail vide la corbeille au bout de 30 jours.

### Mails à répondre

Les mails restés sans réponse passent en tête de la boîte de réception, avec le badge « À répondre », et s'affichent sur
l'accueil. Panel regarde le dernier message de chaque conversation, pendant 30 jours :

- **jamais à répondre** : vous avez répondu (dans Panel ou Gmail), vous êtes en copie cachée, liste de diffusion, envoi
  automatique, adresse « noreply », onglets Promotions, Réseaux sociaux et Forums ;
- **sinon**, selon le nombre de destinataires, votre place (À ou CC), les questions et les mots-clés (« peux-tu », « merci de
  confirmer », « pour information »…).

**Pas de réponse à donner**, dans la conversation, retire un mail ; il revient si un nouveau message arrive.

Avec une IA reliée dans les [paramètres](Parametres), l'avis de l'IA remplace ces mots-clés et ajoute le temps estimé et la
date limite. L'expéditeur, l'objet et le début du mail (2 000 caractères) sont envoyés au fournisseur choisi. En cas de panne
ou de quota épuisé, les règles s'appliquent.

Le contenu d'un mail est chargé à l'ouverture et n'est jamais enregistré. Ses images passent par Panel : l'expéditeur ne voit
pas l'adresse IP du lecteur, mais peut savoir que le mail a été ouvert.
