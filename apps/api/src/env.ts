export type Bindings = {
  DB: D1Database;
  ENCRYPTION_KEY: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  APP_URL?: string;
  ALLOWED_ORIGINS?: string;
  SYNC_BATCH_SIZE?: string;
  LOG_RETENTION_DAYS?: string;
};
