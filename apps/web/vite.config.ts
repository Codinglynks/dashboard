import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// En développement, le proxy /api reproduit la Service Binding de production :
// le navigateur ne parle qu'à une seule origine (pas de CORS).
const apiTarget = process.env.API_DEV_URL ?? 'http://localhost:8787';

export default defineConfig({
  plugins: [react()],
  build: { outDir: 'dist', sourcemap: false },
  server: {
    proxy: { '/api': { target: apiTarget, changeOrigin: false } },
  },
  test: { environment: 'node', include: ['test/**/*.test.ts'] },
});
