export type Bindings = {
  DB: D1Database;
  /** Secret obligatoire : sans lui l'API répond 503 `misconfigured`. */
  ENCRYPTION_KEY: string;
  /** Optionnels : sans eux, l'intégration Google est simplement désactivée (ignorée). */
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  APP_URL?: string;
  ALLOWED_ORIGINS?: string;
  /** Optionnel : base d'URL d'un relais HTTPS vers l'API École Directe (https://…/v3). */
  ED_API_BASE?: string;
  SYNC_BATCH_SIZE?: string;
  LOG_RETENTION_DAYS?: string;
};
