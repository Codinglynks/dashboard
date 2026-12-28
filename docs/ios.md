# Application iOS

Panel pour iPhone et iPad (`apps/ios`) est une application **native** : Swift, SwiftUI et **Liquid Glass**, à partir
d'iOS 26. Elle parle à la même API que le site et n'a aucune dépendance en dehors des bibliothèques d'Apple.

| Élément     | Valeur                                                                    |
| ----------- | ------------------------------------------------------------------------- |
| Identifiant | `app.panel.dashboard` (`.debug` pour une construction d'essai)            |
| Adresse API | `PANEL_ORIGIN`, dans `Config/Release.xcconfig` et `Config/Debug.xcconfig` |
| iOS         | 26.0 au minimum, iPhone et iPad                                           |
| Projet      | `Panel.xcodeproj`, Xcode 26                                               |

Son apparence est une **exception** à la règle n°1 d'[`AGENTS.md`](../AGENTS.md) : la référence y est l'interface d'Apple, pas
Ecole Directe Plus. Le site n'est pas concerné.

## Projet

Les dossiers `Panel`, `Shared`, `PanelNotifications`, `PanelTests` et `PanelUITests` sont synchronisés avec Xcode : un fichier
ajouté sur le disque entre dans sa cible, sans toucher à `project.pbxproj`. Les réglages sont dans `Config/*.xcconfig`.

| Cible                | Contenu                                                                   |
| -------------------- | ------------------------------------------------------------------------- |
| `Panel`              | L'application                                                             |
| `PanelNotifications` | Extension qui déchiffre les alertes ; partage `Shared` avec l'application |
| `PanelTests`         | Tests, avec les données d'essai d'`apps/android`                          |
| `PanelUITests`       | Captures d'écran et parcours sur le simulateur                            |

### Organisation du code

Mêmes dossiers et mêmes noms que dans l'[application Android](android.md#organisation-du-code), pour porter une règle de l'une à
l'autre facilement.

| Dossier         | Contenu                                                                                            |
| --------------- | -------------------------------------------------------------------------------------------------- |
| `Data/Api`      | Client de l'API : cookies, CSRF, erreurs et refus (confidentialité, TOTP, mot de passe à redonner) |
| `Data/Model`    | Modèles des schémas de `packages/shared`, avec une lecture tolérante (`Loose`)                     |
| `Data/Offline`  | Copies des lectures, file d'attente des cases cochées, préchargement                               |
| `Data/Repo`     | Session, comptes reliés, données de l'école, tâches et révisions                                   |
| `Domain`        | Règles sans interface, testées avec les résultats du TypeScript (`golden.json`)                    |
| `UI/Components` | Listes, champs, feuilles, messages : **à réutiliser avant d'écrire un nouveau composant**          |
| `UI/<écran>`    | Un dossier par écran                                                                               |
| `Push`          | Abonnement aux alertes d'Apple                                                                     |
| `Debug`         | API factice et ouverture par les tests ; absents d'une version publiée                             |

`AppContainer` crée ces objets à la main. Un écran les lit dans l'environnement et charge ses données avec `Loader` et `.loads`.

- **Verre** : la barre d'onglets, les barres d'outils et les feuilles l'ont d'office. Aucun contenu n'en porte.
- **Mouvements** : ceux du système. Une première lecture montre des lignes grisées (`SkeletonRows`), une nouvelle lecture un
  indicateur dans la barre (`.showsActivity`), et un nombre qui change défile (`.contentTransition(.numericText())`).

### Session

Les cookies `__Host-session` et `__Host-csrf` sont ceux du site, gardés dans le **trousseau** de l'appareil : ni sauvegardés, ni
copiés sur un autre appareil. Le trousseau survit à la suppression de l'application ; il est donc vidé au premier lancement
d'une nouvelle installation. À la déconnexion, toutes les données de l'appareil sont effacées, même hors ligne.

### Hors ligne

Mêmes règles que sur Android et dans le service worker du site (`apps/web/sw/policy.ts`) : le réseau d'abord, une copie s'il ne
répond pas. Les copies sont exclues des sauvegardes. Devoirs et tâches se cochent hors ligne ; les cases partent au retour du
réseau. Un bandeau au-dessus de la barre d'onglets indique la date des données et ce qui attend.

### Mails et Google

Un mail simple s'affiche en texte natif. Un mail avec sa propre mise en page reste dans une **`WKWebView` verrouillée** : ni
JavaScript, ni réseau, ni accès aux fichiers ; les images passent par l'API. C'est la seule page web de l'application.

« Connecter » (Agenda, Gmail) et « Administration » ouvrent le site dans Safari, **déjà connecté au même compte**, comme
[sur Android](android.md#google).

## Compiler et vérifier

Tout se fait dans GitHub Actions (`.github/workflows/ios.yml`), à chaque push sur `feat/ios-app` qui touche `apps/ios` ou ce
workflow. Rien n'est publié. Les captures sont dans les artefacts `captures-ios-iphone` et `captures-ios-ipad` :

```bash
gh run download <exécution> --pattern 'captures-ios-*' --dir captures
```

Sur un Mac, avec l'**API factice** :

```bash
node apps/web/scripts/mock-api.mjs                   # port 8787
open apps/ios/Panel.xcodeproj                        # puis lancer « Panel » sur un simulateur
```

Une construction d'essai ne parle qu'à cette adresse, jamais à la production. Elle a son propre identifiant et s'appelle « Panel
(essai) » : elle s'installe à côté de l'application publiée.

### Tests

- **Contrat avec l'API et mêmes résultats que le site** : `fixtures.json` et `golden.json`, enregistrés par les scripts
  d'[`apps/android`](android.md#tests), sont lus à leur place. À relancer quand l'API ou une règle change : les deux applications
  sont alors vérifiées.
- **Chaque écran** (`PanelUITests/Shots.swift`) s'ouvre sur le simulateur avec ces réponses, à l'heure où elles ont été
  enregistrées, en clair et en sombre : tous sur iPhone, une sélection sur iPad et en très grande taille de texte.
- **Parcours complet** (`JourneyTests.swift`) avec le vrai client réseau, contre l'API factice : connexion refusée puis acceptée,
  devoir coché, redémarrage, déconnexion.

## Notifications de Panel (Apple)

Notes, devoirs, mails et rappel du soir arrivent même application fermée, avec les mêmes textes que sur le site (jamais la
note). L'API écrit directement à Apple (`apps/api/src/lib/apns.ts`) : ni Firebase, ni autre intermédiaire.

- **Contenu chiffré de bout en bout** (RFC 8291, comme sur Android et le Web Push) avec des clés créées sur l'appareil et
  gardées dans son trousseau. L'extension `PanelNotifications` déchiffre l'alerte avant son affichage. Apple voit l'adresse de
  l'appareil, l'heure, la taille, la priorité et la durée de vie du message, ni le texte ni la page.
- **Écart avec Android** : iOS affiche toujours quelque chose. Une alerte illisible, ou reçue après une déconnexion hors ligne,
  devient « Panel : Nouvelle notification », sans rien révéler.
- **Base** : `push_subscriptions`, sans migration. `id` est l'empreinte de l'adresse de l'appareil ; `data_enc` contient cette
  adresse et les clés publiques, chiffrées.
- **Fin** : déconnexion, fermeture des sessions et désactivation du compte effacent la ligne. L'application supprime aussi ses
  clés à la déconnexion, même hors ligne.

### Mise en place

Il faut un compte **Apple Developer payant**. Sans ces étapes, tout le reste fonctionne : l'application indique seulement que les
notifications ne sont pas disponibles.

1. [Identifiers](https://developer.apple.com/account/resources/identifiers/list) : créer `app.panel.dashboard` avec « Push
   Notifications », et `app.panel.dashboard.notifications` pour l'extension.
2. [Keys](https://developer.apple.com/account/resources/authkeys/list) : créer une clé « Apple Push Notifications service (APNs) »
   et télécharger le fichier `.p8` (une seule fois possible).
3. Créer le secret `APNS_KEY` du Worker `panel-api` (Cloudflare › Workers › `panel-api` › Settings › Variables and Secrets, type
   **Secret**), sur ce modèle, puis ranger le fichier `.p8` en lieu sûr. **Jamais dans le dépôt.**

   ```json
   {
     "teamId": "ABCDE12345",
     "keyId": "ABCDE12345",
     "topic": "app.panel.dashboard",
     "privateKey": "-----BEGIN PRIVATE KEY-----\n…\n-----END PRIVATE KEY-----"
   }
   ```

4. Dans `Config/Shared.xcconfig`, remplacer `Config/Panel.entitlements` par `Config/PanelPush.entitlements`.
5. Citer Apple dans la politique de confidentialité du site avant d'activer ces notifications.

## Installer sur un iPhone

Rien n'est publié ni signé pour l'instant. Avec un Mac et un compte Apple gratuit, Xcode installe l'application sur son propre
iPhone pour 7 jours, sans les notifications. L'App Store et TestFlight demandent un compte Apple Developer payant.

Pour une construction personnelle, `Config/Local.xcconfig` (ignoré par Git) remplace les réglages sans toucher au dépôt :

```
DEVELOPMENT_TEAM = ABCDE12345
PANEL_BUNDLE_ID = fr.exemple.panel
```

## Différences avec Android

- **Pas de mise à jour intégrée** : ni recherche, ni version nécessaire, ni nightly. iOS réserve l'installation à l'App Store.
- **Pas de couleurs du fond d'écran** : iOS ne les donne pas aux applications. La teinte est l'indigo du système.
- Archiver, supprimer et marquer un mail non lu se font aussi en le faisant glisser ou en le touchant longuement.
- L'agenda montre les évènements de la journée entière au-dessus de la grille.
- Une note simulée est oubliée en quittant l'onglet Notes.

Les [différences avec le site](android.md#différences-avec-le-site) sont celles d'Android.

## À tester sur un vrai iPhone

Rien de ce qui suit n'a été essayé sur un appareil :

- [ ] Installation, icône (claire, sombre et teintée), écran de démarrage.
- [ ] Connexion, déconnexion, session gardée après fermeture ; double authentification ; mot de passe proposé par le trousseau.
- [ ] Suppression puis réinstallation : la connexion est redemandée.
- [ ] VoiceOver, très grande taille de texte, contraste élevé, « Réduire la transparence », « Réduire les animations ».
- [ ] Clavier dans une page et dans une feuille ; retour par le bord de l'écran.
- [ ] Agenda : balayer les semaines, déplacer une tâche, créneaux proposés.
- [ ] Mode avion : données consultables, devoir coché puis envoyé au retour du réseau.
- [ ] Google et Administration : Safari s'ouvre, connecté au bon compte ; l'état est à jour au retour.
- [ ] Pièces jointes École Directe et Gmail : aperçu, partage, enregistrement ; impression d'un message et d'un mail.
- [ ] iPad : barre latérale, fenêtres redimensionnées, clavier et trackpad.
- [ ] Avec un compte Apple payant, notifications : activation, essai, réception application ouverte, en arrière-plan et fermée,
      écran verrouillé ; la bonne page s'ouvre ; plus rien n'est lisible après la déconnexion.
