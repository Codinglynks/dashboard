# Application Android

Panel pour Android (`apps/android`) est une application **native** : Kotlin, Jetpack Compose et **Material 3 Expressive**,
avec les couleurs du téléphone (**Material You**) sur Android 12 et plus. Elle parle à la même API que le site et ne
contient aucune page web. Elle s'installe à la main (APK), sans Play Store.

| Élément          | Valeur                                                                  |
| ---------------- | ----------------------------------------------------------------------- |
| Identifiant      | `app.panel.dashboard`                                                   |
| Adresse de l'API | `productionOrigin` d'`app/build.gradle` (`BuildConfig.PANEL_ORIGIN`)    |
| Android          | 8.0 (API 26) au minimum, cible API 37                                   |
| Interface        | Compose, Material 3 1.5 (Expressive), navigation-compose                |
| Réseau, données  | OkHttp, kotlinx.serialization, fichiers privés ; pas de base de données |
| Code             | `apps/android/android/app/src/main/kotlin/app/panel/dashboard/`         |

Son apparence est une **exception** à la règle n°1 d'[`AGENTS.md`](../AGENTS.md) : la référence y est Material 3, pas Ecole
Directe Plus. Le site n'est pas concerné.

## En images

Données inventées (API factice), rendues par les tests à partir du vrai code de l'application.

| Clair                                                  | Sombre                                                   |
| ------------------------------------------------------ | -------------------------------------------------------- |
| ![Accueil, clair](android/captures/accueil-clair.webp) | ![Accueil, sombre](android/captures/accueil-sombre.webp) |
| ![Agenda, clair](android/captures/agenda-clair.webp)   | ![Agenda, sombre](android/captures/agenda-sombre.webp)   |

Tous les écrans : [`android/captures`](android/captures).

## Organisation du code

| Dossier         | Contenu                                                                                            |
| --------------- | -------------------------------------------------------------------------------------------------- |
| `data/api`      | Client de l'API : cookies, CSRF, erreurs et refus (confidentialité, TOTP, mot de passe à redonner) |
| `data/model`    | Modèles Kotlin des schémas de `packages/shared`                                                    |
| `data/offline`  | Copies des lectures, file d'attente des cases cochées, préchargement                               |
| `data/repo`     | Session, comptes reliés, données de l'école, tâches et révisions                                   |
| `domain`        | Règles sans Android, portées du TypeScript et testées avec ses résultats (`golden.json`)           |
| `ui/theme`      | Couleurs, formes, typographie ; `page` et `card` sont les deux fonds de l'application              |
| `ui/components` | Page, listes, champs, fenêtres : **à réutiliser avant d'écrire un nouveau composant**              |
| `ui/<écran>`    | Un dossier par écran                                                                               |
| `push`          | Alertes Firebase, déchiffrées sur le téléphone                                                     |
| `update`        | Mise à jour intégrée                                                                               |

`AppContainer` crée ces objets à la main (pas d'injection automatique). Un écran les lit par `LocalContainer` et charge ses
données avec `rememberLoader`.

### Animations

Tout passe par `ui/components/Motion.kt` et `Skeleton.kt` ; aucune durée ni courbe à inventer dans un écran.

| Situation                                | Composant                                                                           |
| ---------------------------------------- | ----------------------------------------------------------------------------------- |
| Première lecture d'une liste, d'un texte | `SkeletonList`, `SkeletonText`, `SkeletonMessage`, `SkeletonGrades`                 |
| Squelette, puis donnée                   | `Arrival` (fondu, la hauteur suit)                                                  |
| Nouvelle lecture, donnée déjà affichée   | `Page(busy = loader.updating)` : vague sous la barre du haut, après 0,3 s d'attente |
| Action sans formulaire                   | `rememberQuickAction` : même vague, sans rien ajouter                               |
| Bouton qui attend                        | `SubmitButton(busy = …)`, ou `BusyLabel` dans un autre bouton                       |
| Arrivée d'une carte ou d'une ligne       | `Appear` ; `ItemGroup` le fait déjà pour ses lignes                                 |
| Texte ou nombre qui change               | `RollingText`                                                                       |
| Changement de page ou d'onglet           | `PageMotion`, réglé une fois dans `SignedInApp`                                     |

Les pages **glissent** avec les valeurs d'Android pour ses propres écrans (`activity_open_enter.xml` et les trois autres, dans
`data/res/anim` du SDK) : 96 dp, 450 ms, fondu très court. Navigation a des animations à part pour le geste de retour
(`predictivePop…`) : sans elles, la page rétrécit dans une boîte. Pendant ce geste, la page s'efface sur les premiers 35 %, puis la
précédente apparaît.

Une arrivée ne se joue qu'une fois, pas à chaque retour sur la page. « Supprimer les animations », dans les réglages
d'Android, les coupe toutes.

### Session

Les cookies `__Host-session` et `__Host-csrf` sont ceux du site, gardés dans le stockage privé de l'application. Au premier
lancement après l'ancienne application, elle **reprend la session** de sa WebView : pas de reconnexion. À la déconnexion,
toutes les données de l'appareil sont effacées, même hors ligne.

À la connexion et à la création d'un compte, `data/api/AppAttestation.kt` fait certifier par la puce du téléphone que
l'application est bien celle publiée ([Sécurité](wiki/Securite.md#clients-officiels)). Rien n'est demandé tant que l'API n'a pas
activé ce contrôle.

### Hors ligne

Mêmes règles que le service worker du site (`apps/web/sw/policy.ts`) : le réseau d'abord, une copie s'il ne répond pas. Le
préchargement suit celui du site, au plus toutes les 30 minutes. Devoirs et tâches se cochent hors ligne ; les cases partent au
retour du réseau. Une barre en bas de l'écran indique la date des données et ce qui attend.

### Mails

Un mail simple s'affiche en texte natif. Un mail avec sa propre mise en page (tableaux, images, styles) reste dans une **WebView
verrouillée** : ni JavaScript, ni réseau, ni accès aux fichiers ; les images passent par l'API. Compose ne sait pas afficher un
mail HTML. C'est la seule WebView de l'application.

### IA gratuite et sans clé

Avec l'IA d'OVHcloud, c'est le **téléphone** qui contacte OVHcloud (`data/api/KeylessAi.kt`), comme le navigateur sur le site :
sans clé ni cookie de Panel, à deux requêtes par minute. Pour les mails, l'API prépare les requêtes et vérifie les réponses par groupes de quatre ; les
objectifs de révision sont demandés avec les mêmes consignes que le site (`domain/Keyless.kt`, comparé par `golden.mjs`). Un APK
plus ancien ne connaît pas cette IA : il n'analyse pas les mails et ne propose pas d'objectifs quand elle est choisie.

### L'API et l'APK évoluent séparément

L'API doit rester compatible avec les APK encore utilisés, ou exiger une version plus récente
([ci-dessous](#version-nécessaire)). Une nightly et un APK d'essai utilisent l'API et la base de **production** : les données
sont les vraies.

## Construire en local

Il faut un JDK 21 et le SDK Android (`platforms;android-37.0`, `build-tools;37.0.0`), avec `ANDROID_HOME`. Le dossier
`apps/android/android` s'ouvre dans Android Studio.

```bash
cd apps/android/android
./gradlew :app:testDebugUnitTest :app:lintDebug      # tests et analyse
./gradlew assembleDebug                              # app/build/outputs/apk/debug/app-debug.apk
```

Avec l'**API factice**, depuis un émulateur (l'ordinateur y est `10.0.2.2`) :

```bash
node apps/web/scripts/mock-api.mjs                   # port 8787
cd apps/android/android && ./gradlew installDebug -PpanelOrigin=http://10.0.2.2:8787
```

HTTP n'est accepté que dans un APK de débogage, et seulement vers cette adresse.

Un APK de débogage a son propre identifiant (`app.panel.dashboard.debug`) et s'appelle « Panel (essai) » : il s'installe
à côté de l'application publiée. Il a la version 1, ne cherche pas de mise à jour tout seul et refuserait une version
publiée (autre identifiant, autre signature).

Sa clé, `app/debug.keystore` (mot de passe `android`), est volontairement dans le dépôt : elle est la même sur chaque
ordinateur et dans GitHub Actions, donc un APK d'essai s'installe par-dessus le précédent. Elle ne signe rien d'autre.

### Tests

- **Contrat avec l'API** : `node apps/android/scripts/fixtures.mjs` enregistre les réponses de l'API factice. Un champ que les
  modèles Kotlin ne savent pas lire fait échouer les tests. À relancer quand l'API change.
- **Mêmes résultats que le site** : `node apps/android/scripts/golden.mjs` enregistre ce que calcule le TypeScript (moyennes,
  objectifs, révisions…), comparé au portage Kotlin.
- **Chaque écran** (`ui/Shots.kt`) s'affiche en clair et en sombre avec ces données, dans la JVM (Robolectric). Les captures `chargement-*`
  gardent les réponses en attente pour montrer les squelettes. Pour en garder les images :

```bash
./gradlew :app:recordRoborazziDebug -Pshots='agenda|notes'   # app/build/captures ; sans -Pshots : tous
```

## Clé de signature

La même clé signe les nightly et les releases. Elle est à créer **une seule fois** :

```bash
keytool -genkeypair -v -keystore panel.keystore -alias panel \
  -keyalg RSA -keysize 4096 -validity 10000 -storetype PKCS12
keytool -list -v -keystore panel.keystore -alias panel   # empreintes SHA-1 et SHA-256
base64 -w0 panel.keystore                                # valeur d'ANDROID_KEYSTORE_BASE64 (macOS : base64 -i)
```

> [!CAUTION]
> **Clé perdue = plus aucune mise à jour possible** : il faudrait désinstaller puis réinstaller l'app sur chaque
> téléphone. Clé volée = n'importe qui peut signer une fausse mise à jour. Garder `panel.keystore` et son mot de passe
> en deux endroits hors du dépôt (gestionnaire de mots de passe et support chiffré). Les secrets de GitHub ne se
> relisent pas : ils ne sont pas une sauvegarde.

En PKCS12, le mot de passe de la clé est celui du fichier : `ANDROID_KEYSTORE_PASSWORD` et `ANDROID_KEY_PASSWORD` ont la
même valeur.

## Préparer la publication

À faire dans cet ordre, **avant** de fusionner sur `dev` ou de poser un tag :

1. **Espace Workers KV** `panel-android` : déjà créé, son ID est dans `apps/api/wrangler.toml` (binding
   `ANDROID_RELEASES`). Sur un autre compte : `wrangler kv namespace create panel-android`, puis remplacer cet ID et
   `CLOUDFLARE_ACCOUNT_ID` dans `android.yml`. KV est compris dans l'offre gratuite, sans carte bancaire (25 Mio par
   fichier, 1 Go au total).
2. **Jeton Cloudflare** : My Profile › API Tokens › Create Custom Token, avec la seule permission « Account › Workers KV
   Storage › Edit », limitée à ce compte.
3. **Secrets GitHub** (Settings › Secrets and variables › Actions) :

| Secret                      | Valeur                                     |
| --------------------------- | ------------------------------------------ |
| `ANDROID_KEYSTORE_BASE64`   | Le fichier `panel.keystore` en base64      |
| `ANDROID_KEYSTORE_PASSWORD` | Mot de passe du fichier                    |
| `ANDROID_KEY_ALIAS`         | `panel`                                    |
| `ANDROID_KEY_PASSWORD`      | Mot de passe de la clé (le même en PKCS12) |
| `CLOUDFLARE_API_TOKEN`      | Le jeton de l'étape 2                      |

4. Conseillé : la **variable** `ANDROID_CERT_SHA256` (empreinte SHA-256 affichée par `keytool -list`). Le workflow
   s'arrête alors si la clé n'est pas la bonne.

## Publier

`.github/workflows/android.yml` :

- **Nightly** : construite depuis `dev` chaque nuit, seulement si `apps/android` ou ce workflow a changé depuis la
  précédente. GitHub retarde souvent les exécutions planifiées, parfois de plusieurs heures : il y a donc un essai par
  heure, de 0 h 23 à 5 h 23 (heure de Paris), et le premier qui aboutit suffit pour la nuit. GitHub lit cet horaire dans le
  workflow de `main` : un changement sur `dev` ne compte qu'une fois fusionné.
  À la demande, même sans changement : Actions › Android › **Run workflow**, en laissant la branche `main` ; c'est
  toujours `dev` qui est construite. Le workflow de `main` ne construit rien : il se relance sur `dev`, pour que le code
  de `dev` n'ait jamais accès au cache de `main` (d'où deux exécutions par nightly). Version `vX.Y.Z+<sha court>`, où X.Y.Z est la dernière release. Ses notes
  listent les commits, avec leurs contributeurs, depuis cette release puis depuis la nightly précédente : tous sur GitHub,
  15 par section dans l'app. Le tag de la pre-release reste `nightly`, remplacé à chaque fois ; KV garde les 5 dernières.
  Si `dev` modifie les workflows avant `main`, GitHub refuse de déplacer ce tag : la nightly est publiée quand même, avec
  un avertissement.
- **Release** : un tag `vX.Y.Z` posé sur `main`, le plus simple étant de publier une release depuis GitHub. Ses notes
  deviennent celles de l'app et l'APK y est ajouté. Pour un tag poussé seul, le workflow crée la release avec le message
  du tag annoté ou, sinon, les commits depuis la release précédente.

```bash
git tag -a v1.0.0 -m "Première version Android"
git push origin v1.0.0
```

- **`versionCode`** : numéro d'exécution du workflow, commun aux deux canaux et toujours croissant. Ne pas renommer
  `android.yml` : le compteur repartirait de 1, et le workflow refuserait de publier.
- **Tests et analyse** : seulement dans les pull requests. Nightly et releases s'en passent, pour être publiées plus vite.
- **Pull request** : tests et APK d'essai seulement. Aucun secret, aucune publication. Un commentaire donne le lien de
  l'APK (7 jours, connexion à GitHub nécessaire) ; il est mis à jour à chaque construction. GitHub ne permet pas de
  joindre un fichier à un commentaire depuis un workflow. Depuis un fork, pas de commentaire : l'APK est dans les
  artefacts de l'exécution.
  Rien ne se construit sans l'accord d'un mainteneur, par l'approbation native de GitHub : dans l'exécution en attente
  (lien « Details » de la pull request), **Review deployments › build-android › Approve and deploy**. On peut approuver
  sa propre pull request. Chaque nouveau commit redemande l'accord et annule la demande précédente.
- **Réglage de l'approbation** (une seule fois) : Settings › Environments › **New environment**, nommé `build-android`,
  puis cocher **Required reviewers**, y ajouter les mainteneurs et enregistrer. Laisser « Prevent self-review » décoché
  et « Deployment branches and tags » sur « No restriction ». Sans relecteur, le workflow échoue au lieu de construire.
- **Ordre** : APK dans KV, GitHub Release, puis manifeste. Un téléphone ne voit une version qu'une fois tout publié.
- **Échec en cours de publication** : relancer le travail, il reprend sur la GitHub Release existante.
- **Nightly `1.0.1-nightly.*`** : ces toutes premières versions refusent les noms en `+<sha>`. Installer une fois à la
  main une nightly plus récente, par-dessus et sans désinstaller ; les mises à jour intégrées reprennent ensuite.
- **Délai** : KV met jusqu'à une minute, parfois plus, à montrer une nouvelle version partout.

L'APK est téléchargeable sans connexion, à la même adresse que le site : il ne contient aucun secret.

| Route (`apps/api/src/routes/app.ts`)            | Contenu                         |
| ----------------------------------------------- | ------------------------------- |
| `GET /api/app/android/:canal`                   | Manifeste (`release`/`nightly`) |
| `GET /api/app/android/:canal/<versionCode>.apk` | APK, limité en débit par réseau |

### Analyse de sécurité (CodeQL)

`.github/workflows/codeql.yml` analyse le site, les workflows et l'application. L'application est compilée pour cela à
chaque push sur `main` et chaque semaine, jamais dans une pull request.

- **Réglage** (une seule fois, avant de fusionner ce workflow) : Settings › Advanced Security › CodeQL analysis, passer
  de « Default » à « Advanced » ou désactiver la configuration par défaut. Tant qu'elle est active, GitHub refuse les
  résultats du workflow.
- **Version de Kotlin** : CodeQL refuse les versions trop récentes (« Kotlin version … is too recent »). L'analyse compile
  donc avec `CODEQL_KOTLIN`, sans effet sur l'APK. Retirer ce remplacement quand CodeQL accepte la version du catalogue.

## Installer

1. Sur le téléphone, télécharger l'APK depuis la GitHub Release (dépôt privé : il faut y avoir accès), ou le recevoir
   autrement.
2. L'ouvrir et autoriser l'installation depuis cette source quand Android le demande.
3. Dans Panel, **Plus › Paramètres › Mise à jour** : autoriser « Installer des applis inconnues » pour Panel lui-même, et
   les notifications. Sans la première, Android refuse toute mise à jour venant de l'app, même sans confirmation.

Google étend une [vérification des développeurs](https://developer.android.com/developer-verification) aux applications
installées hors du Play Store : quatre pays depuis le 30 septembre 2026 pour les magasins participants, puis
progressivement partout en 2027. Un compte « limited distribution » est prévu pour un partage jusqu'à 50 appareils. À
surveiller : sans inscription, l'installation à la main pourrait demander des étapes de plus.

## Déploiement du site

Un déploiement du site ne change pas l'application, et « Forcer le rechargement » (Admin) ne la concerne pas. Les notes d'une
release s'ouvrent une fois l'APK mis à jour, sauf si l'utilisateur les a déjà lues sur le site ; elles restent dans
Plus › Nouveautés.

## Mise à jour intégrée

1. Recherche au lancement (au plus une fois par heure), toutes les 12 heures en arrière-plan (WorkManager) et à la
   demande. Android peut retarder la recherche en arrière-plan, et l'arrête si l'app est « forcée à s'arrêter ».
2. Choix (`UpdatePolicy`) : releases seulement, ou la plus récente des deux canaux si « Installer les nightly » est
   coché. Jamais une version égale ou plus ancienne ; décocher l'option ne rétrograde pas.
3. Téléchargement dans le cache privé, sans cookie ni redirection. Avec l'Économiseur de données, l'app prévient
   seulement.
4. Vérification (`ApkVerifier`) : taille, SHA-256, nom du paquet, signature identique à celle de l'app installée,
   `versionCode` annoncé et supérieur. Le SHA-256 est recalculé pendant la remise à Android.
5. Installation (`PackageInstaller`). Sur Android 12 et plus, elle peut se faire sans confirmation si l'app n'est pas à
   l'écran ; sinon par le bouton « Installer ». Android garde le dernier mot et peut demander une confirmation.
6. Pop-up « Mise à jour disponible » dans l'app, quand une version est prête ou à télécharger. « Mettre à jour »
   lance l'étape suivante et ouvre l'écran de mise à jour ; « Plus tard » la repousse au lendemain.
7. L'APK est supprimé après l'installation (au redémarrage de l'app), un échec, une annulation, un fichier corrompu ou
   un téléchargement interrompu. Une version annulée ou en échec n'est plus téléchargée d'office : seulement à la
   demande.

Ces notifications sont créées sur le téléphone, sans Firebase. Si elles sont refusées, l'écran de mise à jour donne les
mêmes informations.

### L'écran de mise à jour

`UpdateActivity` et `UpdateScreen.kt`, séparés du reste : ils marchent sans être connecté et même si Panel est bloqué.

Il s'ouvre depuis Paramètres › Mise à jour, la pop-up ou une notification, même sans être connecté.

### Version nécessaire

Panel Admin (Synchronisations sur le site, Maintenance dans l'app) › « Application Android » : numéro `X.Y.Z` en dessous duquel l'app **n'affiche plus que l'écran de
mise à jour**, sans retour possible à Panel. Le téléchargement y commence tout seul.

- L'API refuse une version qui n'est pas encore publiée en release : personne n'est bloqué sans rien à installer.
- L'app lit `GET /api/app/android/minimum` au lancement, à son retour à l'écran, puis toutes les 5 minutes. Sans réponse, la dernière valeur connue s'applique, même hors ligne.
- Une nightly `1.2.0+<sha>` compte comme la `1.2.0`. Un APK d'essai n'est jamais bloqué.
- Vider le champ débloque les applications à leur prochaine vérification.
- Les APK publiés avant cet écran ne connaissent pas la version nécessaire : ils ne sont pas bloqués.

## Google

Google refuse ses pages dans une application. « Connecter » (Agenda, Gmail) ouvre le site dans le navigateur,
**déjà connecté au même compte**, sur Paramètres › Connexions. L'app relit l'état de Google à son retour. Se connecter à
Panel **avec** Google n'est pas proposé dans l'app.

- L'app demande un jeton (`POST /api/auth/web-handoff`) et ouvre `/from-app#<jeton>`. Il est aléatoire, haché en base,
  valable une minute, utilisable une fois, et ne marche plus si l'app s'est déconnectée. Dans le fragment, il n'est pas
  envoyé avec l'adresse.
- La session du navigateur garde l'ancienneté de la connexion de l'app : rattacher un nouveau compte Google peut encore
  demander le mot de passe.
- Un navigateur déjà connecté à un **autre** compte Panel n'est pas changé de compte : un message le signale.
- Limite connue : un lien fabriqué par un autre utilisateur de Panel, ouvert dans la minute dans un navigateur
  **non connecté**, le connecterait au compte de cet utilisateur. Vérifier le nom affiché avant de connecter Google.

## Notifications de Panel (Firebase)

Notes, devoirs, mails et rappel du soir arrivent même app fermée, avec les mêmes textes que sur le site (jamais la
note). Le site et la PWA gardent le Web Push.

- **Contenu chiffré de bout en bout** (RFC 8291, comme le Web Push) avec des clés créées sur le téléphone. Google voit
  l'identifiant de l'appareil, l'heure, la taille, la priorité et la durée de vie du message, ni le texte ni la page.
- **Base** : `push_subscriptions`, sans migration. `id` est l'empreinte de l'identifiant Firebase ; `data_enc` contient
  cet identifiant et les clés publiques, chiffrés.
- **Fin** : déconnexion, fermeture des sessions et désactivation du compte effacent la ligne. L'app supprime aussi ses
  clés à la déconnexion, même hors ligne.

### Mise en place (gratuite, sans carte bancaire)

Sans ces étapes, tout le reste fonctionne : l'app n'active simplement pas ces notifications.

1. [Console Firebase](https://console.firebase.google.com) : créer un projet, **sans Google Analytics**.
2. Ajouter une application **Android**, paquet `app.panel.dashboard`, puis télécharger `google-services.json` et le
   placer dans `apps/android/android/app/src/release/` (l'APK d'essai, au nom différent, n'a pas ces notifications).
   **Fait** : projet `app-panel-a93df`. Ce fichier est dans chaque APK et ne contient aucun secret : sa clé d'API
   identifie le projet, sans permettre d'envoyer une notification.
3. [Comptes de service](https://console.cloud.google.com/iam-admin/serviceaccounts) du même projet : créer un compte
   avec le seul rôle **Firebase Cloud Messaging API Admin**, puis une clé JSON.
4. Coller tout le contenu de ce JSON dans le secret `FCM_SERVICE_ACCOUNT` du Worker `panel-api` (Cloudflare › Workers ›
   `panel-api` › Settings › Variables and Secrets, type **Secret**), puis supprimer le fichier. **Jamais dans le dépôt.**
5. Publier une nightly, l'installer, puis Paramètres › Notifications › « Activer les notifications sur cet appareil ».

## Panel Admin

Plus › Administration, pour les administrateurs seulement (`ui/admin`). Mêmes routes, mêmes règles et mêmes confirmations que
sur le site ([wiki](wiki/Administration.md)).

- **Verrou** : un code ouvre les rubriques 15 minutes, sauf les invitations, toujours accessibles. Si le délai expire pendant
  une saisie, le code est redemandé puis l'action reprend, sans perdre le formulaire (`PanelApi.onAdminCodeRequired`).
- **Appareil de confiance** : l'empreinte ou le code du téléphone remplace le code à 6 chiffres, à chaque ouverture
  ([ci-dessous](#clé-de-confiance-de-panel-admin)).
- **Rien n'est gardé sur l'appareil** (`OfflinePolicy`) : l'administration demande une connexion.
- **Maintenance** réunit la version Android nécessaire, le rechargement du site et la politique de confidentialité.
- Les APK plus anciens ouvrent l'administration du site par `/from-app?to=admin` : ne pas retirer cette adresse.

### Clé de confiance de Panel Admin

`ui/auth/TrustedDevice.kt` demande aux **services Google Play** (API FIDO2) de créer la clé dans la puce du téléphone, puis de
signer chaque ouverture. L'application ne voit jamais la clé. Ce que l'API vérifie est décrit dans le
[wiki](wiki/Securite.md#appareils-de-confiance). Administration s'ouvre à l'arrivée et se referme au départ, ou quand
l'application passe à l'arrière-plan (`AdminVisit`).

- **Pourquoi pas une clé Android Keystore créée par l'application** : elle ne servirait pas sur le site, et l'application devrait
  elle-même gérer la clé et la demande d'empreinte. Ici, une seule clé vaut pour Chrome et pour l'application.
- **Pourquoi pas Credential Manager** : ses clés d'accès (_passkeys_) vont dans un gestionnaire de mots de passe et se
  synchronisent.
- **Lien entre l'application et le site** : `apps/web/public/.well-known/assetlinks.json` contient l'empreinte SHA-256 du
  certificat qui signe l'APK publié, avec les deux relations que Google demande (`handle_all_urls` et `get_login_creds`). La
  même valeur est dans `packages/shared/src/trusted-devices.ts` (`ANDROID_CERT_SHA256`) : l'API refuse toute autre application.
  **Si la clé de signature change, modifier les deux.** Si l'adresse du site change, modifier aussi `asset_statements`
  (`res/values/strings.xml`) ; les appareils devront être ajoutés de nouveau.
- **APK d'essai** : jamais autorisé. Sa clé est publique : n'importe qui pourrait signer une application qui se ferait passer pour
  Panel.
- **Ordre de publication** : migration, API et site d'abord, APK ensuite.

## Permissions

| Permission                            | Raison                                                       |
| ------------------------------------- | ------------------------------------------------------------ |
| `INTERNET`                            | Joindre l'API de Panel                                       |
| `REQUEST_INSTALL_PACKAGES`            | Installer une mise à jour                                    |
| `UPDATE_PACKAGES_WITHOUT_USER_ACTION` | Se mettre à jour sans confirmation (Android 12+)             |
| `POST_NOTIFICATIONS`                  | Mises à jour et alertes de Panel (Android 13+, à la demande) |

WorkManager ajoute `ACCESS_NETWORK_STATE`, `WAKE_LOCK` et `RECEIVE_BOOT_COMPLETED` (accordées d'office), pour chercher
une mise à jour app fermée ; Firebase, la permission de recevoir ses messages. Trafic en clair interdit (sauf l'API factice, en débogage) ; aucune sauvegarde ni transfert Android des données.

## Différences avec le site

- La création du premier compte (`/setup`) reste sur le site.
- **Se connecter à Panel avec Google** n'est pas proposé ; relier Google passe par le navigateur.
- Pas de raccourcis clavier, d'effets saisonniers, de filtres d'affichage, ni d'agencement ou de densité des fenêtres d'EDP : la
  taille du texte, le contraste et les animations suivent les réglages d'Android.
- Pas de graphique radar dans les notes : courbe et barres seulement. L'emploi du temps ne s'imprime pas.

## À tester sur un vrai téléphone

Rien de ce qui suit n'a été essayé sur un appareil :

- [ ] Mise à jour depuis l'ancienne application (nightly) : **session gardée**, alertes toujours actives.
- [ ] Connexion, déconnexion, session gardée après fermeture de l'app ; double authentification.
- [ ] Attestation activée, avec l'APK publié : connexion sur un Pixel, un Samsung, un Xiaomi et un téléphone Android 8 ou 9.
- [ ] Couleurs du fond d'écran, puis « désactivé » ; changement de thème ; icônes des barres système.
- [ ] Installation, icône (dont icône thématique), écran de démarrage en clair et en sombre.
- [ ] Clavier dans une page, une fenêtre et une feuille du bas ; geste de retour prédictif ; TalkBack.
- [ ] Agenda : glisser une tâche, changer de semaine d'un geste, créneaux proposés.
- [ ] Mode avion : données consultables, devoir coché puis envoyé au retour du réseau.
- [ ] Google : « Connecter » ouvre le navigateur déjà connecté au bon compte ; l'état est à jour au retour.
- [ ] Administration : code, reverrouillage après 15 minutes, lien d'invitation copié et partagé, annonce publiée.
- [ ] Appareil de confiance, avec l'APK publié : ajout (code puis empreinte), ouverture d'Administration avec l'empreinte puis avec le
      code du téléphone, demande annulée (la fenêtre du code s'ouvre), nouvelle demande après avoir quitté Administration ou changé
      d'application, retrait. Un appareil ajouté dans Chrome doit marcher dans l'application, et l'inverse.
- [ ] Appareil de confiance sur un Samsung et un Xiaomi : l'ajout est accepté. Rien ne s'ajoute à Google Password Manager ni à
      Samsung Pass.
- [ ] Alertes : activation, essai, réception app ouverte, en arrière-plan et fermée, téléphone en veille.
- [ ] Alerte touchée : la bonne page s'ouvre, app ouverte ou fermée. Plus rien n'arrive après la déconnexion.
- [ ] Écran de mise à jour : depuis les Paramètres, la fenêtre et une notification (app ouverte ou fermée), puis retour.
- [ ] Version nécessaire : blocage au lancement et app ouverte, installation, puis déblocage depuis Admin.
- [ ] Pièces jointes École Directe et Gmail (« Ouvrir » compris) ; impression d'un message et d'un mail.
- [ ] Mise à jour au bouton, puis app fermée ; avec et sans « Installer des applis inconnues » ; annulation ; réseau coupé
      pendant le téléchargement ; passage nightly › release.
- [ ] Nouveautés : seulement après l'installation. Annonce urgente : fenêtre, puis bandeau.
- [ ] Notifications de mise à jour : disponible, téléchargement, prête, installée, échec, refusées.
- [ ] Android 8 à 11 (confirmation toujours demandée) et surcouches Samsung ou Xiaomi (arrière-plan plus strict).
