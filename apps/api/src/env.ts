export type Bindings = {
  DB: D1Database;
  /** Secret obligatoire : sans lui l'API répond 503 `misconfigured`. */
  ENCRYPTION_KEY: string;
  /** Optionnels : sans eux, l'intégration Google est simplement désactivée (ignorée). */
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  APP_URL?: string;
  ALLOWED_ORIGINS?: string;
  /** Secret optionnel : clé API Corsfix (`cfx_…`), envoyée côté serveur à proxy.corsfix.com (en-tête x-corsfix-key). */
  CORSFIX_API_KEY?: string;
  /**
   * Connexion par École Directe vérifiée seulement par le NAVIGATEUR (le serveur lui fait confiance, donc
   * falsifiable par quiconque connaît l'id de compte ED d'un utilisateur). Vide = désactivée ; `true` = comptes
   * `user` uniquement ; `all` = y compris les administrateurs.
   */
  ED_TRUST_BROWSER_LOGIN?: string;
  /** `corsfix` : appels École Directe via Corsfix (navigateur : SDK gratuit ; serveur : avec CORSFIX_API_KEY). */
  ED_PROXY?: string;
  /** Optionnel : base d'URL d'un relais HTTPS vers l'API École Directe (https://…/v3). */
  ED_API_BASE?: string;
  SYNC_BATCH_SIZE?: string;
  LOG_RETENTION_DAYS?: string;
};
