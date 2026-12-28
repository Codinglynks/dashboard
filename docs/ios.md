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

Une construction d'essai ne parle qu'à cette adresse, jamais à la production.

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
