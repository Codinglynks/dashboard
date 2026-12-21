# Intégration Pronote : suivi

Objectif : rattacher Pronote comme École Directe, de façon facultative (ED reste la source par défaut), et afficher ses
données dans les écrans natifs d'EDP sans les modifier.

## Choix

- **Conversion côté API** : `/api/pronote/*` reprend les chemins de `/api/ecoledirecte/*` et renvoie les formats bruts
  d'École Directe (`packages/shared/src/ed-raw.ts`). Côté web, `edp/data.ts` change seulement de base
  (`setSchoolSource`) ; aucune page d'EDP ni `vendor/edp/` n'est modifié.
- **Source active** : École Directe si rattaché, sinon Pronote (`AppShell.tsx`).
- **Identifiants** : `loginCredentials` puis `loginToken` (pawnote) ; seul le jeton est chiffré en base, jamais le mot de
  passe. Un verrou par utilisateur (`lock_until`) sérialise les appels ; la session est réutilisée 3 min.
- **Verrou (bail)** : `withLock` (`services/pronote.ts`) prend le verrou pour 45 s et le renouvelle toutes les 15 s tant
  que l'appel dure. Chaque écriture (`saveData`, `saveSession`) vérifie `lock_until` : un appel qui a perdu son bail
  n'écrase plus le jeton d'un autre (`pronote_lease_lost`). Le rattachement et le choix de l'élève passent aussi par
  le verrou. Compte occupé après 30 s : 503 `pronote_busy` avec `Retry-After`, que `api.ts` réessaie (GET seulement).
  Avec une copie en cache, la lecture n'attend pas le verrou (copie servie, rafraîchie en arrière-plan) et la copie
  est enregistrée sous l'élève réellement servi, seulement si le même compte est toujours rattaché (condition dans
  la requête d'écriture) : une réponse tardive ne repeuple pas le cache après un détachement. Un bail perdu avant
  l'enregistrement final fait échouer la requête. Le rattachement revalide le compte sous le verrou ; un compte pris
  entre-temps par un autre utilisateur donne 409.
- **Année scolaire** : les plages de dates sont bornées à `instance.firstDate`/`lastDate` (`schoolYearRange`) ; une
  plage hors de l'année donne une liste vide plutôt qu'une erreur Pronote.
- **Erreurs** : `AuthenticateError` (souvent temporaire côté serveur) devient `unavailable`, pas `bad_credentials`.
- **Identifiants numériques** : les id Pronote (chaînes) sont hachés (FNV-1a) pour les composants d'EDP.

## Sécurité

- **Adresses** : `pronoteFetch` (`integrations/pronote.ts`) n'accepte que HTTPS vers `*.index-education.net` et les
  domaines de `PRONOTE_ALLOWED_HOSTS`, suit les redirections à la main en vérifiant chacune et refuse celles qui
  changent d'origine (les en-têtes, dont les cookies de session, ne partent jamais ailleurs) ; il sert au client
  pawnote et au relais des pièces jointes. `/link` refuse d'emblée une autre adresse (400
  `pronote_host_not_allowed`). Une pièce jointe dont les en-têtes n'arrivent pas en 30 s est abandonnée.
- **Tâches dérivées** : `homeworkRef(élève, devoir, 'pronote')` donne `pronote:{élève}:{devoir}` (API, adaptateur des
  tâches, pied de carte) ; `linkedRef` accepte ce préfixe.
- **File hors ligne** : une file par source scolaire (`homework` pour École Directe, `pronote` pour Pronote ;
  `setOutboxSchool` choisit la file active). Les devoirs cochés hors ligne pour une source sont conservés quand on
  change de source, et envoyés au retour sur celle-ci. L'envoi garde la source de son début (API visée et file
  vidée), même si l'affichage change pendant l'envoi.
- **Source inconnue** : si le statut d'École Directe ou de Pronote ne répond pas (erreur réseau, 5xx), `AppShell`
  garde la dernière source connue (`localStorage`) au lieu de basculer sur l'autre. `EdpProvider` est remonté
  (`key={school}`) quand la source change, pour ne pas mélanger les données des deux services.

## Interface (règle n°1)

- Formulaire : `panel/PronoteLinkForm.tsx`, calqué sur `LoginForm` d'EDP (`TextInput` `login-input`, `SegmentedControl`,
  `Button#submit-login` et ses états, `p.error-message`, CSS `LoginForm.css`).
- Réglages : section « Pronote » sous « École Directe », même structure que `EdConnection` (`DropDownMenu` pour choisir
  l'élève, « Se reconnecter », « Détacher »).
- Reconnexion : `LoginBottomSheet` d'EDP avec le formulaire Pronote, prérempli avec l'adresse, l'identifiant et le
  type de compte (élève ou parent) renvoyés par `/api/pronote/status`.
- Accueil et pages sans compte : `schoolNotice` (`EdNotLinked.tsx`) nomme le service que l'instance propose
  (École Directe, Pronote ou les deux), avec la même `PanelNotice` qu'avant.
- Messagerie Pronote (lecture seule) : classe `messaging-read-only` sur la racine (les listes de dossiers d'EDP
  s'affichent dans un portail), qui masque « Créer un dossier », les actions du lecteur sauf « Imprimer » et « Marquer
  comme non lu ». Rien n'est retiré de la messagerie École Directe.
- Vérifié avec l'API factice : clair et sombre, 1440, 768, 390 et 375 px, sans débordement (`MOCK_PRONOTE_KIND=parent`
  pour la reconnexion d'un compte parent).

## Limites

Comptes Pronote directs uniquement (pas d'ENT/CAS, pas de QR code, pas de double authentification), messagerie en
lecture seule, pas de fil d'actualité, de documents ni de synchronisation cron. Non testé sur un espace réel.

## Onboarding

L'étape `ed` de l'assistant devient l'étape scolaire : titre « École Directe ou Pronote » quand l'instance propose les
deux, `SegmentedControl` d'EDP « Votre établissement utilise » (même rangée `.setting` que l'étape Préférences), puis
`EdLinkForm` ou `PronoteLinkForm`. Pas d'étape supplémentaire (un établissement utilise l'un ou l'autre) ni de
changement du schéma : `OnboardingContext` gagne `pronoteEnabled` et `pronoteLinked` (facultatifs) ; l'étape est
visible si l'un des deux services est proposé et faite si l'un des deux est lié. Le récapitulatif nomme le service
rattaché. Vérifié avec l'API factice (`MOCK_USER=u-new`) : clair et sombre, 1440, 768, 390 et 375 px, rattachement au
doigt à 375 px.

Les formulaires de l'assistant portent `id="login-form"`, comme dans les Réglages : les styles d'EDP
(`LoginForm.css`, `.login-option`, `.login-hint`) sont écrits pour cet identifiant. Avec un autre identifiant, la case
« Enregistrer le mot de passe » et les mentions se chevauchaient dans le formulaire École Directe.

## Confidentialité

La page `/privacy` décrit Pronote (mot de passe jamais enregistré, jeton et identifiant chiffrés, cache de 7 jours au
plus, suppression au détachement). `PRIVACY_POLICY_VERSION` passe à `2026-12-21` : l'acceptation est redemandée à
tous les comptes.
