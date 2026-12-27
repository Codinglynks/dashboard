# Application Android

Panel pour Android est une coquille [Capacitor](https://capacitorjs.com) (`apps/android`) qui affiche le site de
production, ou celui de la branche `dev` pour une nightly, dans une WebView, avec ce que la WebView ne sait pas faire :
enregistrer un fichier, imprimer, se mettre à jour. Elle s'installe à la main (APK), sans Play Store.

| Élément                   | Valeur                                                                             |
| ------------------------- | ---------------------------------------------------------------------------------- |
| Identifiant               | `app.panel.dashboard`                                                              |
| Adresse chargée           | `server.url` d'`apps/android/capacitor.config.json` ; nightly : `scripts/site.mjs` |
| Android                   | 8.0 (API 26) au minimum, cible API 37                                              |
| Capacitor                 | 9.2                                                                                |
| Code propre à l'app (web) | `apps/web/src/panel/native/`, actif si `Capacitor.isNativePlatform()`              |
| Code natif                | `apps/android/android/app/src/main/kotlin/app/panel/dashboard/`                    |

## Le compromis de `server.url`

La documentation de Capacitor réserve `server.url` au rechargement à chaud et le déconseille en production. Panel
l'utilise quand même, pour garder **la même origine** que le site : cookies `__Host-` en `SameSite=Lax`, contrôle CSRF,
relais `/api` et service worker fonctionnent sans aucun changement. Embarquer le site changerait l'origine
(`https://localhost`) et obligerait à passer les cookies en `SameSite=None` et à ouvrir CORS.

Ce que cela coûte, et ce qui le limite :

- **Le pont natif est exposé à une page distante.** Un site compromis pourrait appeler les plugins. Une seule origine
  est autorisée (aucun `allowNavigation` : tout autre lien s'ouvre dans le navigateur). Les plugins sont réduits au
  nécessaire : ils n'exposent aucun fichier existant et ne laissent choisir ni l'adresse, ni le fichier, ni la version
  d'une mise à jour. `CapacitorHttp` et `CapacitorCookies` sont désactivés, les chemins `/_capacitor_…` fermés.
- **Il faut du réseau au premier lancement.** Une page de secours embarquée (`scripts/offline-page.mjs`) s'affiche
  alors. Ensuite, le service worker du site prend le relais comme dans la PWA.
- **Le site et l'APK évoluent séparément.** Un site récent peut tourner dans un vieil APK : le code de `panel/native/`
  doit tolérer un plugin ou un état inconnu.
- **Un magasin d'applications pourrait refuser l'app.** Sans objet ici.

## Le site des nightly et des APK d'essai

Une nightly affiche `https://dev-panel-web.marco-haswani-7f2.workers.dev`, l'aperçu de `panel-web` que Cloudflare
déploie à chaque push sur `dev`. Les releases
affichent la production.

Un APK d'essai affiche l'aperçu Cloudflare de la branche de sa pull request (`https://<branche>-panel-web.…`), qui suit
chaque push sur cette branche. Si cet aperçu ne répond pas au bout de 5 minutes, ou depuis un fork, il affiche la
production ; le commentaire de la pull request donne l'adresse utilisée. L'aperçu supprimé, l'APK ne s'ouvre plus.

- **API et base de production** : les données sont les vraies, et un changement d'API sur une branche n'y est pas visible.
- **Autre origine, donc autre session** : il faut se reconnecter en passant d'une release à une nightly, et inversement.
- **Google** : ajouter `https://dev-panel-web.marco-haswani-7f2.workers.dev` aux URI de redirection, avec les mêmes
  chemins que la production (README § 1), pour pouvoir y connecter un compte.
- **Mises à jour** : toujours lues en production (`plugins.PanelUpdate.origin`). Un site de `dev` en panne n'empêche pas
  de recevoir la nightly qui le corrige.

## Construire en local

Il faut Node 24, un JDK 21 et le SDK Android (`platforms;android-37.0`, `build-tools;37.0.0`), avec `ANDROID_HOME`.

```bash
pnpm install
pnpm --filter @panel/android run sync      # page de secours, puis cap sync
cd apps/android/android
./gradlew :app:testDebugUnitTest :app:lintDebug      # tests et analyse
./gradlew assembleDebug                    # app/build/outputs/apk/debug/app-debug.apk
```

Un APK de débogage a son propre identifiant (`app.panel.dashboard.debug`) et s'appelle « Panel (essai) » : il s'installe
à côté de l'application publiée. Il a la version 1, ne cherche pas de mise à jour tout seul et refuserait une version
publiée (autre identifiant, autre signature).

Sa clé, `app/debug.keystore` (mot de passe `android`), est volontairement dans le dépôt : elle est la même sur chaque
ordinateur et dans GitHub Actions, donc un APK d'essai s'installe par-dessus le précédent. Elle ne signe rien d'autre.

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

- **Nightly** : chaque push sur `dev`. Version `vX.Y.Z+<sha court>`, où X.Y.Z est la dernière release. Ses notes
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
- **Pull request** : tests et APK d'essai seulement. Aucun secret, aucune publication. Un commentaire donne le lien de
  l'APK (7 jours, connexion à GitHub nécessaire) ; il est mis à jour à chaque construction. GitHub ne permet pas de
  joindre un fichier à un commentaire depuis un workflow. Depuis un fork, pas de commentaire : l'APK est dans les
  artefacts de l'exécution.
  Rien ne se lance à l'ouverture ni à chaque commit : il faut l'accord d'un mainteneur, à redonner après de nouveaux
  commits. Soit une review « Approve », soit l'étiquette `build-android` (à retirer puis remettre pour relancer) :
  GitHub interdit d'approuver sa propre pull request.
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

- **Pas de rechargement** : un déploiement ne recharge pas l'app ouverte, contrairement au site et à la PWA. Elle affiche
  le nouveau site à son prochain démarrage, puisqu'elle le charge à distance. « Forcer le rechargement » (Admin) vaut
  toujours pour elle.
- **Numéro sous le logo et patch notes** : ils suivent la version de l'APK. Les notes d'une release s'ouvrent une fois
  l'APK mis à jour, sauf si l'utilisateur les a déjà lues sur le site.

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

## Google

Google refuse ses pages dans une WebView. Dans l'app, « Connecter » (Agenda, Gmail) ouvre le site dans le navigateur,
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

- **Pas de `@capacitor/push-notifications`** : il n'affiche pas un message chiffré quand l'app est fermée, et utilise des
  fonctions de Firebase obsolètes depuis juin 2026. `push/` (Kotlin) le remplace.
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

## Permissions

| Permission                            | Raison                                                       |
| ------------------------------------- | ------------------------------------------------------------ |
| `INTERNET`                            | Charger Panel                                                |
| `REQUEST_INSTALL_PACKAGES`            | Installer une mise à jour                                    |
| `UPDATE_PACKAGES_WITHOUT_USER_ACTION` | Se mettre à jour sans confirmation (Android 12+)             |
| `POST_NOTIFICATIONS`                  | Mises à jour et alertes de Panel (Android 13+, à la demande) |

WorkManager ajoute `ACCESS_NETWORK_STATE`, `WAKE_LOCK` et `RECEIVE_BOOT_COMPLETED` (accordées d'office), pour chercher
une mise à jour app fermée ; Firebase, la permission de recevoir ses messages. Trafic en clair interdit ; aucune sauvegarde ni transfert Android des données.

## Pas encore disponible dans l'app

- **Google** : se connecter à Panel avec Google.
- **Choisir un fichier** à joindre passe par le sélecteur d'Android ; prendre une photo directement n'est pas proposé.

## À tester sur un vrai téléphone

Rien de ce qui suit n'a été essayé sur un appareil :

- [ ] Google : « Connecter » ouvre le navigateur déjà connecté au bon compte ; l'état est à jour au retour dans l'app.
- [ ] Alertes : activation, bouton « Tester », réception app ouverte, en arrière-plan et fermée, téléphone en veille.
- [ ] Alerte touchée : la bonne page s'ouvre, app ouverte ou fermée. Plus rien n'arrive après la déconnexion.
- [ ] Installation, icône (dont icône thématique), écran de démarrage en clair et en sombre.
- [ ] Couleur des icônes des barres système en changeant de thème dans Panel ; zones de sécurité ; clavier dans une
      fenêtre et dans une bottom sheet.
- [ ] Connexion, déconnexion, session gardée après fermeture de l'app.
- [ ] Premier lancement en mode avion : page de secours, puis « Réessayer ». Lancement hors ligne ensuite.
- [ ] Retour : fenêtre, bottom sheet, menu, page précédente, puis sortie de l'app. Geste et boutons.
- [ ] Liens externes, politique de confidentialité, pièces jointes École Directe et Gmail (« Ouvrir » compris).
- [ ] Impression d'un message École Directe, d'un mail et de l'emploi du temps.
- [ ] Mise à jour au bouton, puis app fermée ; avec et sans « Installer des applis inconnues » ; annulation ; réseau coupé
      pendant le téléchargement ; passage nightly › release.
- [ ] Pop-up de mise à jour : « Mettre à jour » et « Plus tard » ; patch notes seulement après l'installation.
- [ ] Notifications : disponible, téléchargement, prête, installée, échec, refusées. Les toucher, app fermée ou ouverte,
      connecté ou non.
- [ ] Android 8 à 11 (confirmation toujours demandée) et surcouches Samsung ou Xiaomi (arrière-plan plus strict).
