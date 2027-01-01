import { generateKeyPairSync } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-pool-workers';
import { defineConfig } from 'vitest/config';

// Compte de service Firebase fictif : la clé, créée à chaque lancement, ne sert qu'aux tests.
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const serviceAccount = {
  project_id: 'panel-test',
  client_email: 'panel@panel-test.iam.gserviceaccount.com',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
};

export default defineConfig(async () => {
  const migrations = await readD1Migrations(
    fileURLToPath(new URL('./migrations', import.meta.url).href),
  );
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: './wrangler.toml' },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            // Clé de test (32 octets, base64). Jamais utilisée en production.
            ENCRYPTION_KEY: 'dGVzdC1rZXktdGVzdC1rZXktdGVzdC1rZXktMTIzNDU=',
            GOOGLE_CLIENT_ID: 'test-client-id',
            GOOGLE_CLIENT_SECRET: 'test-client-secret',
            APP_URL: '',
            // Les tests simulent École Directe en direct (pas de relais) sauf mention contraire.
            ED_API_BASE: '',
            ED_RELAY_KEY: '',
            ED_WIREGUARD_CONF: '',
            GITHUB_REPO: 'exemple/panel',
            GITHUB_TOKEN: 'test-github-token',
            FCM_SERVICE_ACCOUNT: JSON.stringify(serviceAccount),
          },
        },
      }),
    ],
    test: {
      setupFiles: ['./test/setup.ts'],
      include: ['test/**/*.test.ts'],
    },
  };
});
