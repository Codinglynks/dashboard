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
workflow. Rien n'est publié. Les captures sont dans l'artefact `captures-ios` de l'exécution :

```bash
gh run download <exécution> --name captures-ios --dir captures
```

Sur un Mac, avec l'**API factice** :

```bash
node apps/web/scripts/mock-api.mjs                   # port 8787
open apps/ios/Panel.xcodeproj                        # puis lancer « Panel » sur un simulateur
```

Une construction d'essai ne parle qu'à cette adresse, jamais à la production.
