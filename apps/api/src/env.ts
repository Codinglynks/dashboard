export type Bindings = {
  DB: D1Database;
  /** Optionnel : APK et manifestes de l'application Android. Sans lui, aucune mise à jour n'est proposée. */
  ANDROID_RELEASES?: KVNamespace;
  /** Secret obligatoire : sans lui l'API répond 503 `misconfigured`. */
  ENCRYPTION_KEY: string;
  /** Ancienne clé, le temps que le nettoyage quotidien ait tout rechiffré avec la nouvelle. */
  ENCRYPTION_KEY_PREVIOUS?: string;
  /** Optionnels : sans eux, l'intégration Google est simplement désactivée (ignorée). */
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** `true` : désactive uniquement Gmail (Calendar et la connexion Google restent actifs). */
  DISABLE_GMAIL?: string;
  APP_URL?: string;
  ALLOWED_ORIGINS?: string;
  /** Base d'URL du relais École Directe (`https://relais.exemple.fr/v3`, voir deploy/ed-proxy). */
  ED_API_BASE?: string;
  /** Protocole École Directe : `web` (défaut) ou `mobile` (BlocksDirecte). */
  ED_PROTOCOL?: string;
  /** Secret optionnel : clé partagée avec le relais (en-tête x-relay-key). */
  ED_RELAY_KEY?: string;
  /** Secret optionnel : contenu complet d'un `.conf` WireGuard, par lequel le relais joint École Directe. */
  ED_WIREGUARD_CONF?: string;
  /** File d'attente des appels au relais, utilisée seulement avec ED_WIREGUARD_CONF. */
  RELAY_QUEUE?: DurableObjectNamespace;
  /** Limites générales de l'API, par réseau et par compte (`[[ratelimits]]` de wrangler.toml). */
  NETWORK_LIMITER: RateLimit;
  USER_LIMITER: RateLimit;
  /** `true` : désactive l'intégration Pronote (proposée par défaut, jamais activée sans rattachement). */
  DISABLE_PRONOTE?: string;
  /** Domaines Pronote acceptés en plus de index-education.net (séparés par des virgules). */
  PRONOTE_ALLOWED_HOSTS?: string;
  /** Adresse de contact de l'administrateur, affichée dans la politique de confidentialité (secret ou variable). */
  ADMIN_CONTACT_EMAIL?: string;
  /** Dépôt dont les releases sont annoncées (`propriétaire/dépôt`). */
  GITHUB_REPO?: string;
  /** Secret optionnel : jeton GitHub en lecture seule. Sans lui, aucune version n'est annoncée. */
  GITHUB_TOKEN?: string;
  /** Secret optionnel : compte de service Firebase (JSON), pour les notifications de l'application Android. */
  FCM_SERVICE_ACCOUNT?: string;
  /** Optionnels, ensemble : connexions réservées au site (Turnstile) et à l'application (attestation matérielle). */
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  SYNC_BATCH_SIZE?: string;
  LOG_RETENTION_DAYS?: string;
};
