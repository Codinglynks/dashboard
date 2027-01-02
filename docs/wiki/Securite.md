# Sécurité

[← Accueil du wiki](Home.md)

## Comptes et sessions

- Accès sur invitation. Google et École Directe n'ouvrent que des comptes déjà rattachés.
- Sessions de 14 jours, dans un cookie inaccessible au JavaScript. Seule leur empreinte est en base.
- Mots de passe hachés (PBKDF2-SHA256, 100 000 itérations). Personne ne peut les lire.
- Mots de passe courants refusés à la création (liste intégrée, rien n'est envoyé à un service externe), ainsi que les suites et
  le nom d'utilisateur.
- Rattacher ou détacher une méthode de connexion, ou activer la double authentification, demande une connexion de moins de 15
  minutes : au-delà, Panel redemande le mot de passe.
- Changer de mot de passe ferme toutes les sessions et en ouvre une nouvelle sur l'appareil utilisé. Un changement de rôle
  ferme celles de la personne concernée.
- Un lien de réinitialisation liste les autres méthodes de connexion du compte, pour détacher celles qui sont inconnues.
- Double authentification facultative pour les utilisateurs, **obligatoire** pour les administrateurs, dont la page est de
  nouveau verrouillée après 15 minutes.
- Tentatives limitées, sur une fenêtre fixe :

| Action                                             | Limite            |
| -------------------------------------------------- | ----------------- |
| Connexion, par réseau                              | 30 en 10 minutes  |
| Connexion, par identifiant depuis un même réseau   | 8 en 10 minutes   |
| Connexion, par identifiant, tous réseaux confondus | 100 en 10 minutes |
| Confirmation du mot de passe                       | 10 en 15 minutes  |
| Code de double authentification                    | 10 en 10 minutes  |
| Appareil de confiance                              | 60 en 10 minutes  |
| Code du premier administrateur                     | 5 en 15 minutes   |
| Création de compte                                 | 10 en 15 minutes  |

Un réseau est une adresse IPv4 ou un préfixe IPv6 /64. Une requête de plus de 1 Mo est refusée.

Toute l'API est aussi limitée à 300 requêtes par minute et par compte, et à 900 par réseau.

## Appels à École Directe

Tout Panel joint École Directe par une seule adresse IP, qu'un trop grand nombre d'appels pourrait faire bloquer. Chaque appel
réel (connexion, lecture, téléchargement, synchronisation automatique) est donc compté trois fois :

| Limite          | En 1 minute | En 10 minutes |
| --------------- | ----------- | ------------- |
| Par compte      | 30          | 150           |
| Par réseau      | 60          | 300           |
| Pour tout Panel | 100         | 600           |

- Une lecture servie par le cache ne compte pas, un appel refusé non plus.
- Limite atteinte : Panel affiche la dernière copie enregistrée, ou une erreur `rate_limited` s'il n'y en a pas.
- La page Administration → Logs signale chaque limite atteinte (`ed_rate_limited`), une fois par fenêtre.
- La synchronisation automatique n'a pas de réseau : elle compte pour le compte synchronisé et pour tout Panel.
- Les valeurs sont dans `apps/api/src/lib/ed-limits.ts`. La limite par minute de tout Panel doit rester sous celle du relais
  (`RATE_LIMIT_PER_MINUTE`, 120 par défaut).

## Clients officiels

Facultatif ([mise en place](Configuration.md#turnstile-et-attestation-de-lapplication)). Concerne la connexion par mot de passe
ou École Directe, la création de compte et le changement de mot de passe par lien.

- **Site** : Turnstile, invisible, chargé sur ces seules pages. L'API fait valider le jeton, à usage unique, par Cloudflare.
- **Application Android** : la puce du téléphone certifie un défi de l'API, à usage unique et valable 2 minutes. Le certificat,
  signé par Google, donne le nom et la signature de l'application et l'état du téléphone. L'API refuse une autre application, un
  autre signataire et un téléphone au chargeur de démarrage déverrouillé ou au système modifié, qui peuvent utiliser le site.
- **Ce que cela ne prouve pas** : un navigateur piloté par un robot peut passer Turnstile, et une session ouverte peut être
  utilisée par un autre programme. Les droits et les limites restent vérifiés par l'API à chaque requête.

Code : `apps/api/src/services/official-client.ts`, `apps/web/src/panel/auth/turnstile.ts` et `AppAttestation.kt`.

## Appareils de confiance

Un administrateur peut ouvrir l'administration avec l'empreinte ou le code de déverrouillage de son téléphone (WebAuthn). Panel
n'enregistre qu'une **clé publique** : la clé privée ne sort pas de la puce du téléphone.

- **Rien n'est cru sur parole** : à l'ajout, Android fournit une preuve signée par Google (attestation matérielle). L'API vérifie
  que la clé a été créée dans la puce, qu'elle exige l'empreinte ou le code à chaque usage, qu'elle n'est ni synchronisée ni
  exportable, que le téléphone n'a pas été modifié, que ses correctifs de sécurité ont un an au plus et que la preuve n'est pas
  révoquée par Google. Cette preuve n'est demandée qu'à l'ajout.
- **Refusés** : iPhone, ordinateurs, gestionnaires de mots de passe, Android modifié (chargeur de démarrage déverrouillé), sans
  correctif récent ou sans puce sécurisée. Ils gardent le code de double authentification.
- **Ajout** : un code de double authentification valide est exigé. **Retrait** : immédiat, avec le mot de passe si la connexion
  date de plus de 15 minutes.
- **Ouverture** : chaque demande est à usage unique, liée à la session et valable 3 minutes. L'administration se referme dès
  qu'on la quitte, et au plus tard après 15 minutes.
- Tous les appareils sont retirés si la double authentification est changée ou réinitialisée, ou si le rôle change.
- Les ouvertures figurent dans l'audit, les ajouts, retraits et refus dans les journaux.

Code : `apps/api/src/services/webauthn.ts` et `trusted-devices.ts`.

## Données

| Donnée                                | Stockage                                                               |
| ------------------------------------- | ---------------------------------------------------------------------- |
| Jetons Google, École Directe, Pronote | Chiffrés (AES-256-GCM)                                                 |
| Clé API de l'IA reliée                | Chiffrée. Jamais renvoyée au navigateur.                               |
| Secret de double authentification     | Chiffré                                                                |
| Appareils de confiance                | Nom, dates et clé publique. La clé privée reste dans le téléphone.     |
| Notes et réponses scolaires en cache  | Chiffrées                                                              |
| Mot de passe École Directe            | Non enregistré, sauf choix explicite. Alors chiffré.                   |
| Mot de passe Pronote                  | Jamais enregistré                                                      |
| Mails                                 | Expéditeur, destinataire, objet, date et libellés. Jamais le contenu.  |
| Adresse d'envoi des notifications     | Chiffrée. Effacée à la déconnexion.                                    |
| Tâches et en-têtes de mails           | **Non chiffrés par Panel**, protégés par le chiffrement de l'hébergeur |

Chaque valeur chiffrée est liée à son compte : recopiée sur un autre, elle devient illisible. La clé se change sans perte de
données (voir [Configuration](Configuration.md#changer-la-clé-de-chiffrement)).

Avec une IA reliée (facultatif), l'expéditeur, l'objet et le début des mails sont envoyés au fournisseur choisi par
l'utilisateur. Le mail est traité comme une donnée non fiable : l'IA n'a aucun outil, et sa réponse se limite à trois valeurs
vérifiées (réponse attendue, minutes, date).

Avec l'IA gratuite d'OVHcloud, c'est le **navigateur** (ou l'application Android) qui envoie ces données, sans clé, cookie ni référent : l'accès est limité
par adresse IP et ne peut pas passer par l'API, commune à tous les comptes. OVHcloud voit donc l'adresse IP de l'utilisateur.
L'API prépare la requête, puis vérifie la réponse comme celle des autres IA. Le contrat d'OVHcloud (Public Cloud, annexe
« AI Endpoints ») exclut l'entraînement sur les données et leur conservation ; les journaux d'appels, adresse IP comprise, sont
gardés au moins un an.

Quand l'utilisateur demande des objectifs de révision, la matière, le début de l'énoncé du contrôle, la durée des séances et
les jours restants sont envoyés au même fournisseur. L'énoncé est traité comme une donnée non fiable, et n'est ni enregistré
ni journalisé. La réponse se limite à un texte court par séance, que l'utilisateur relit avant de valider.

Les notifications passent par le service du navigateur (Google, Mozilla, Apple ou Microsoft), qui ne reçoit qu'un contenu
chiffré pour l'appareil. Panel n'envoie que vers les domaines connus de ces services. Le texte peut s'afficher sur un écran
verrouillé : une nouvelle note est annoncée sans sa valeur.

Chaque table métier porte l'identifiant de l'utilisateur, et chaque requête filtre dessus.

## Durées de conservation

| Donnée                         | Durée                          |
| ------------------------------ | ------------------------------ |
| Session                        | 14 jours                       |
| Cache École Directe et Pronote | 7 jours au plus                |
| Journaux et audit              | 90 jours par défaut            |
| Annonces expirées              | 30 jours après leur expiration |
| Données du compte              | Jusqu'à sa suppression         |

## Navigateur et réseau

- Toute modification exige une origine valide et un jeton CSRF lié à la session.
- Le HTML des messages est nettoyé avant affichage : scripts, champs, identifiants, classes et ressources externes sont
  retirés.
- La politique de sécurité (CSP) n'autorise que l'origine de Panel, avec quatre exceptions : Turnstile
  (`challenges.cloudflare.com`, seul script externe), la connexion Google, un test de
  connectivité (`connectivitycheck.gstatic.com`) qui distingue une panne du serveur d'une coupure d'Internet, et l'IA sans clé
  d'OVHcloud (`oai.endpoints.kepler.ai.cloud.ovh.net`), contactée seulement si l'utilisateur l'a activée.
- `panel-api` n'est pas exposé sur Internet : seul `panel-web` peut le joindre.
- Le relais École Directe n'accepte que des requêtes signées par sa clé, vers une destination fixe, et ne journalise ni
  identifiant ni contenu.

La politique destinée aux utilisateurs est sur la page `/privacy`. Quand le traitement des données change, la mettre à jour
et augmenter `PRIVACY_POLICY_VERSION` (`packages/shared/src/privacy.ts`) pour redemander l'acceptation.
