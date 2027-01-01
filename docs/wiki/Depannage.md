# Dépannage

[← Accueil du wiki](Home.md)

## Utilisateurs

### « Lien invalide » en ouvrant une invitation

Le lien a expiré ou a déjà servi. En demander un nouveau à l'administrateur.

### Mot de passe oublié

L'administrateur crée un **lien de mot de passe**, valable 24 heures. La page liste aussi les autres méthodes de connexion du
compte : décocher celles qu'on ne reconnaît pas les détache.

### Téléphone perdu (double authentification)

Un administrateur crée un **lien de mot de passe**. Choisir un nouveau mot de passe avec ce lien efface aussi la double
authentification. S'il s'agit du seul
administrateur, suivre la procédure du
[README](../../README.md#double-authentification-des-administrateurs).

Un appareil de confiance perdu se retire dans **Paramètres › Compte et sécurité**, depuis n'importe quel autre appareil.

### L'appareil de confiance est refusé

- **À l'ajout** : seul un Android récent, non modifié, avec un écran verrouillé et les services Google Play est accepté. Sur les
  autres, utiliser le code.
- **« Les correctifs de sécurité de cet appareil datent de plus d'un an »** : installer les mises à jour d'Android, puis réessayer. Si
  le fabricant n'en propose plus, utiliser le code.
- **Dans l'application, « Cette version de l'application n'est pas autorisée »** : l'APK d'essai ne peut pas s'en servir. Pour
  l'application publiée, voir [la clé de confiance](../android.md#clé-de-confiance-de-panel-admin).
- **« La vérification de l'appareil auprès de Google a échoué »** : la liste des preuves révoquées ne répond pas. Réessayer plus
  tard.

### École Directe ou Pronote demande de se reconnecter

La session de l'établissement a expiré. Se reconnecter depuis la fenêtre affichée ou les Paramètres. Pour École Directe,
enregistrer le mot de passe évite de le refaire à chaque fois.

### Les données semblent anciennes

Vérifier la pastille « Hors ligne ». Sinon, l'établissement répond mal et Panel affiche sa dernière copie : réessayer plus tard.

### Aucune notification n'arrive

Dans **Paramètres → Notifications**, toucher **Tester**. Si rien ne s'affiche, vérifier que les notifications de Panel ou du
navigateur sont autorisées dans les réglages du téléphone, et que l'économie de batterie ne les bloque pas. Si l'essai arrive
mais pas les nouvelles notes ni les nouveaux devoirs, se reconnecter à École Directe : les alertes demandent une session valide ou le mot de passe
enregistré.

### Aucun créneau libre

Vérifier qu'un compte scolaire est rattaché ou que Google Calendar est connecté, puis les règles de **Paramètres → Temps libre** : durée minimale, pauses, jours
exclus.

### Un créneau libre tombe pendant un cours

Si « Vos cours ne sont pas pris en compte » est affiché, l'emploi du temps est indisponible : réessayer plus tard, ou se
reconnecter dans **Paramètres → Connexions** si la session a expiré. Sinon, vérifier l'élève sélectionné, et si le cours
est annulé ou une permanence : ces heures comptent comme libres.

### Un cours annulé ne libère pas son créneau

Le cours est sans doute aussi dans Google Agenda, avec d'autres heures ou un titre qui ne nomme pas la matière : Panel ne
le reconnaît pas. Y supprimer l'événement.

### « Planifier » n'apparaît pas

Google Calendar n'est pas connecté, ou sa connexion a expiré. La refaire dans **Paramètres → Connexions**.

## Administrateurs

### Le code est refusé juste après la connexion

Un code ne sert qu'une fois. Attendre le suivant, 30 secondes au plus.

### Un compte n'est pas synchronisé

Regarder **Administration → Synchronisations**. `reauth_required` signifie que l'utilisateur doit se reconnecter,
`student_required` qu'il doit choisir un élève.

## Hébergeurs

### « Configuration incomplète » (503)

Le secret `ENCRYPTION_KEY` n'est pas défini sur `panel-api`.

### Google se déconnecte chaque semaine

L'application Google est en mode test. La publier « En production ».

### La connexion Google échoue

L'URI de redirection ne correspond pas exactement, ou l'adresse n'est pas dans les origines JavaScript autorisées. Les
adresses de prévisualisation ne fonctionnent pas avec Google.

### École Directe ne fonctionne pas

| Message                                               | Cause et solution                                                                                                    |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| « Le relais École Directe a refusé la clé »           | `ED_RELAY_KEY` diffère de la clé du relais                                                                           |
| « École Directe a refusé la requête (HTTP 403/429) »  | L'adresse IP du relais est bloquée : changer d'hébergeur                                                             |
| École Directe ne répond plus avec `ED_WIREGUARD_CONF` | Lire les lignes `wireguard : …` des logs de la fonction Netlify ; vérifier que le `.conf` n'est pas utilisé ailleurs |
| Identifiants refusés alors qu'ils sont corrects       | Lancer `deploy/ed-proxy/tools/ed-login-test.mjs`, puis essayer `ED_PROTOCOL = "mobile"`                              |

Diagnostic détaillé :
[README](../../README.md#-identifiants-invalides--alors-quils-sont-corrects--diagnostic-sur-le-vps).

### Une variable du tableau de bord revient à son ancienne valeur

Elle est définie dans `apps/api/wrangler.toml`, qui l'écrase à chaque déploiement. La modifier dans ce fichier.

## Limites connues

- École Directe et Pronote n'ont pas d'API officielle : leur fonctionnement peut changer sans préavis.
- L'intégration Pronote a été validée sur des données simulées, pas sur un espace réel.
- Un seul calendrier Google, le principal.
- Pas de codes de secours pour la double authentification.
