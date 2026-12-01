import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
// @ts-expect-error postcss-pxtorem n'est pas typé.
import pxtorem from 'postcss-pxtorem';
import { defineConfig } from 'vitest/config';
import hoverMedia from './postcss-hover-media';

// En développement, le proxy /api reproduit la Service Binding de production :
// le navigateur ne parle qu'à une seule origine (pas de CORS).
const apiTarget = process.env.API_DEV_URL ?? 'http://localhost:8787';

// CSS d'Ecole Directe Plus (src/vendor/edp) : ses tailles en px sont converties en rem au build pour suivre
// l'échelle de l'interface (`font-size` de :root, voir src/panel/tokens.css). rootValue = 10 : EDP pose
// `:root { font-size: 0.625em }` (1rem = 10px), donc la conversion seule ne change aucun pixel ; seule la
// base de :root réduit ensuite l'interface. Bordures de 1px et media queries restent en px.
const vendorEdpDir = fileURLToPath(new URL('./src/vendor/edp/', import.meta.url));

const publicDir = fileURLToPath(new URL('./public/', import.meta.url));

/** Fichiers de public/ servis tels quels (hors `_headers`, lu par la plateforme d'assets). */
function publicFiles(dir = publicDir): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return publicFiles(path);
    return name === '_headers' ? [] : [`/${relative(publicDir, path).replaceAll('\\', '/')}`];
  });
}

// Identifiant du build : le client le compare à /version.json pour se recharger après un déploiement.
const buildId = Date.now().toString(36);

export default defineConfig({
  define: { __BUILD_ID__: JSON.stringify(buildId) },
  plugins: [
    react(),
    {
      name: 'panel-version',
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'version.json',
          source: JSON.stringify({ build: buildId }),
        });
      },
    },
    {
      // Service worker (hors ligne) : construit à part, avec la liste des fichiers à enregistrer.
      name: 'panel-service-worker',
      apply: 'build',
      buildStart() {
        this.emitFile({
          type: 'chunk',
          id: fileURLToPath(new URL('./sw/service-worker.ts', import.meta.url)),
          fileName: 'sw.js',
        });
      },
      generateBundle(_options, bundle) {
        const sw = bundle['sw.js'];
        if (sw?.type !== 'chunk') return;
        const files = [
          ...Object.keys(bundle)
            .filter((name) => !['sw.js', 'index.html', 'version.json'].includes(name))
            .filter((name) => !name.endsWith('.map'))
            .map((name) => `/${name}`),
          ...publicFiles(),
        ];
        sw.code = `self.__PANEL_PRECACHE__=${JSON.stringify({ build: buildId, files })};\n${sw.code}`;
      },
    },
  ],
  css: {
    postcss: {
      plugins: [
        // `:hover` seulement sur appareils à survol (écrans tactiles : pas d'effet collé), sans modifier vendor/edp.
        hoverMedia(),
        pxtorem({
          rootValue: 10,
          unitPrecision: 5,
          propList: ['*'],
          minPixelValue: 2,
          mediaQuery: false,
          replace: true,
          exclude: (file: string) =>
            !file.replaceAll('\\', '/').startsWith(vendorEdpDir.replaceAll('\\', '/')),
        }),
      ],
    },
  },
  build: { outDir: 'dist', sourcemap: false },
  server: {
    proxy: { '/api': { target: apiTarget, changeOrigin: false } },
  },
  test: { environment: 'node', include: ['test/**/*.test.ts'] },
});
