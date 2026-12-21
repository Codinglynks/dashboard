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
- **Identifiants numériques** : les id Pronote (chaînes) sont hachés (FNV-1a) pour les composants d'EDP.

## Sécurité

- **Adresses** : `pronoteFetch` (`integrations/pronote.ts`) n'accepte que HTTPS vers `*.index-education.net` et les
  domaines de `PRONOTE_ALLOWED_HOSTS`, suit les redirections à la main en vérifiant chacune ; il sert au client
  pawnote et au relais des pièces jointes. `/link` refuse d'emblée une autre adresse (400
  `pronote_host_not_allowed`).
- **Tâches dérivées** : `homeworkRef(élève, devoir, 'pronote')` donne `pronote:{élève}:{devoir}` (API, adaptateur des
  tâches, pied de carte) ; `linkedRef` accepte ce préfixe.
- **File hors ligne** : enregistrée avec sa source scolaire (`setOutboxSchool`) ; des devoirs cochés pour une autre
  source ne sont ni affichés ni envoyés.

## Interface (règle n°1)

- Formulaire : `panel/PronoteLinkForm.tsx`, calqué sur `LoginForm` d'EDP (`TextInput` `login-input`, `SegmentedControl`,
  `Button#submit-login` et ses états, `p.error-message`, CSS `LoginForm.css`).
- Réglages : section « Pronote » sous « École Directe », même structure que `EdConnection` (`DropDownMenu` pour choisir
  l'élève, « Se reconnecter », « Détacher »).
- Reconnexion : `LoginBottomSheet` d'EDP avec le formulaire Pronote.
- Vérifié avec l'API factice : clair et sombre, 1440, 768, 390 et 375 px, sans débordement.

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
