# Installation

[← Accueil du wiki](Home.md)

Cette page donne l'ordre des étapes. Les commandes et réglages complets sont dans le [README](../../README.md).

## Prérequis

- Un compte Cloudflare. Le plan gratuit suffit pour un usage familial.
- Node.js 20 ou plus (22 recommandé) et pnpm 10.
- Selon les besoins : un projet Google Cloud, et un relais pour École Directe.

## Étapes

1. **Base de données** ([README § 2](../../README.md#2-base-de-données-d1)) : créer la base D1 `panel-db` et reporter son
   identifiant dans `apps/api/wrangler.toml`.
2. **API** ([README § 3](../../README.md#3-déploiement-par-lintégration-git-de-cloudflare-workers-builds)) : créer le projet
   Cloudflare `panel-api`, racine `apps/api`. **À déployer en premier.**
3. **Clé de chiffrement** : définir le secret `ENCRYPTION_KEY` (`openssl rand -base64 32`).
   **À sauvegarder** : sans elle, les données chiffrées sont perdues.
4. **Frontend** : créer le projet `panel-web`, racine `apps/web`.
5. **Domaine** ([README § 5](../../README.md#5-domaine-personnalisé-et-cloudflare-access)) : le rattacher à `panel-web`,
   jamais à `panel-api`.
6. **Premier administrateur** : voir ci-dessous.
7. **Services facultatifs** : Google et École Directe.

Chaque release ou hotfix est ensuite déployé automatiquement, migrations de base comprises
([README § 3](../../README.md#releases-et-hotfix)).

> Les prévisualisations de branche utilisent l'API et la base **de production**. Ne pas s'en servir pour des essais risqués.

## Premier administrateur

1. Ouvrir l'adresse de Panel : sans aucun compte, la page `/setup` s'affiche.
2. Lire le code d'accès dans les logs du Worker `panel-api`, à la ligne `[BOOTSTRAP]`. Il est valable 60 minutes.
3. Saisir le code, choisir un nom d'utilisateur et un mot de passe.
4. Ajouter la double authentification, obligatoire.

## Google (facultatif)

Créer un client OAuth et activer les API Calendar et Gmail ([README § 1](../../README.md#1-projet-google-cloud-calendar--gmail--connexion-google--optionnel)).
Deux points à ne pas manquer :

- **Publier l'application en production** : en mode test, Google coupe l'accès tous les 7 jours.
- Déclarer exactement l'URI de redirection `https://<domaine>/api/auth/google/callback`.

## École Directe (facultatif)

École Directe refuse les adresses IP de Cloudflare. Les appels passent donc par un **relais**, à héberger soi-même :

| Option            | Avantage              | Limite                                                 |
| ----------------- | --------------------- | ------------------------------------------------------ |
| VPS Ubuntu        | Contrôle complet      | Serveur et nom de domaine à gérer                      |
| Netlify Functions | Gratuit, sans serveur | IP de centre de données, qu'École Directe peut refuser |

Reporter ensuite l'adresse du relais dans `ED_API_BASE` et sa clé dans `ED_RELAY_KEY`. Les identifiants des élèves transitent
par ce relais : il doit être de confiance. Procédures :
[VPS](../../README.md#installer-le-relais-sur-un-vps-ubuntu-server-2204--2404) et
[Netlify](../../README.md#sans-vps--relais-sur-netlify-functions-gratuit), avec sortie possible par un
[serveur WireGuard](../../README.md#sortir-par-un-serveur-wireguard-relais-netlify).

## Pronote (facultatif)

Rien à installer : Pronote est proposé par défaut. Pour un espace hébergé hors d'`index-education.net`, ajouter son domaine
à `PRONOTE_ALLOWED_HOSTS`.
