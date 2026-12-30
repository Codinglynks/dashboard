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
- **QR code** : seul moyen pour un compte d'ENT, sans mot de passe Pronote. `POST /api/pronote/link/qr` reçoit le texte du QR
  code et le code à 4 chiffres ; `parsePronoteQr` (`packages/shared`) le contrôle, `loginQrCode` (pawnote) l'échange contre le
  même jeton que la connexion par mot de passe. Un code faux ou un QR code périmé donne `pronote_qr_refused`. `status.qr`
  indique ce mode, que le formulaire reprend à la reconnexion. Site : image lue par `jsqr`, chargé à la demande
  (`BarcodeDetector` manque à Safari et Firefox). Android : appareil photo des services Google Play, ou image (`zxing`).
- **Verrou (bail)** : `withLock` (`services/pronote.ts`) prend le verrou pour 45 s et le renouvelle toutes les 15 s tant
  que l'appel dure. Chaque écriture (`saveData`, `saveSession`) vérifie `lock_until` : un appel qui a perdu son bail
  n'écrase plus le jeton d'un autre (`pronote_lease_lost`). Le rattachement et le choix de l'élève passent aussi par
  le verrou. L'attente du verrou double à chaque essai (250 ms à 4 s), soit une dizaine de requêtes D1 au plus
  (limite de 50 par invocation sur le plan gratuit). Compte occupé après 30 s : 503 `pronote_busy` avec `Retry-After`, que `api.ts` réessaie (GET seulement).
  Avec une copie en cache, la lecture n'attend pas le verrou (copie servie, rafraîchie en arrière-plan) et la copie
  est enregistrée sous l'élève réellement servi, seulement si le même compte est toujours rattaché (condition dans
  la requête d'écriture) : une réponse tardive ne repeuple pas le cache après un détachement. Un bail perdu avant
  l'enregistrement final fait échouer la requête. Le rattachement revalide le compte sous le verrou ; un compte pris
  entre-temps par un autre utilisateur donne 409. `needsReauth` est relu sous le verrou : un jeton refusé n'est pas
  réessayé par les appels qui attendaient (Pronote suspendrait l'adresse du Worker).
- **Année scolaire** : les plages de dates sont bornées à `instance.firstDate`/`lastDate` (`schoolYearRange`) ; une
  plage hors de l'année donne une liste vide plutôt qu'une erreur Pronote.
- **Erreurs** : `AuthenticateError` (souvent temporaire côté serveur) devient `unavailable`, pas `bad_credentials`.
- **Identifiants numériques** : les id Pronote (chaînes) ne valent que pour la session qui les a donnés. Les
  identifiants exposés sont hachés (FNV-1a) à partir de champs stables (`stableIds`) : devoir = date à rendre,
  matière et énoncé ; séance = début et matière ; note = période, date, matière et intitulé ; discussion = auteur et
  objet (départagés par ancienneté). Un élève garde l'identifiant numérique de son rattachement ; ses ressources
  (`resourceId`) et la liste des élèves sont relues à chaque reconnexion par jeton (élève ajouté ou retiré ; élève
  choisi disparu : 409 `student_required`).
- **Codes matière** : nom en capitales sans accents ; au-delà de 16 caractères, 11 caractères et une empreinte du
  nom complet, pour ne pas confondre deux matières proches.
- **Notes « Absent zéro » / « Non rendu zéro »** : `valeur` à `0` (comptées dans la moyenne comme dans Pronote), le
  libellé passe dans `commentaire`.
- **Devoirs cochés** : 20 au plus par requête (un appel Pronote chacun ; `sendHomeworkDone` découpe l'envoi). Un
  devoir introuvable dans la fenêtre de recherche donne 404 et sa tâche dérivée n'est pas modifiée.
- **Contrôles** : Pronote ne les signale que dans l'emploi du temps (`lesson.test`), pas dans le cahier de textes. Le devoir
  de la même matière pour le même jour devient le contrôle (à plusieurs, celui dont l'énoncé parle d'un contrôle). Sans
  devoir, l'évaluation s'affiche comme un contrôle, avec un identifiant à part (au-delà de 2^32) : sa case « Effectué » est
  gardée dans Panel (`evaluations_done`, migration 0030) et n'est jamais envoyée à Pronote. Un cours annulé ne compte pas.
  Si l'emploi du temps ne répond pas, les devoirs s'affichent quand même et la liste porte `complete: false` : l'interface
  n'en conclut pas qu'un contrôle est annulé. Un seul appel Pronote de plus par lecture (`timetableFromIntervals`
  accepte une période), mis en cache avec les devoirs.
- **Nom du titulaire** : jamais en clair (colonne `label` vidée, migration 0017), seulement dans `data_enc`.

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
  l'élève, « Se reconnecter », « Détacher »). Pour la source affichée, choisir l'élève change l'index de l'URL
  (`/app/:userId`), comme le sélecteur d'élève du header ; `AppShell` l'enregistre.
- Adresse de l'espace : champ `text` avec `inputMode="url"` (une adresse sans `https://` est acceptée, le serveur la
  complète).
- Reconnexion : `LoginBottomSheet` d'EDP avec le formulaire Pronote, prérempli avec l'adresse, l'identifiant et le
  type de compte (élève ou parent) renvoyés par `/api/pronote/status`.
- Accueil et pages sans compte : `schoolNotice` (`EdNotLinked.tsx`) nomme le service que l'instance propose
  (École Directe, Pronote ou les deux), avec la même `PanelNotice` qu'avant.
- Messagerie Pronote (lecture seule) : classe `messaging-read-only` sur la racine (les listes de dossiers d'EDP
  s'affichent dans un portail), qui masque « Créer un dossier », les actions du lecteur sauf « Imprimer » et « Marquer
  comme non lu ». Rien n'est retiré de la messagerie École Directe.
- QR code : `SegmentedControl` « Identifiants / QR code » en tête du formulaire, `Button` qui ouvre le choix d'image (comme
  la photo de profil), code dans un `TextInput`. Avec l'API factice, le code est `1234`.
- Vérifié avec l'API factice : clair et sombre, 1440, 768, 390 et 375 px, sans débordement (`MOCK_PRONOTE_KIND=parent`
  pour la reconnexion d'un compte parent).

## Limites

Identifiants Pronote ou QR code (pas de connexion directe à un ENT/CAS, pas de double authentification), messagerie en
lecture seule, pas de fil d'actualité, de documents ni de synchronisation cron. Non testé sur un espace réel : la
portée des identifiants Pronote (session ou durable) reste à confirmer ; les identifiants exposés n'en dépendent plus.
Le signalement des évaluations (`lesson.test`) reste aussi à confirmer sur un espace réel.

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
