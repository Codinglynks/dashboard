#!/usr/bin/env node
/** Site embarqué dans l'APK : copie `apps/web/dist` dans `www/`, servi par SiteAssets.kt. */
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseHeaders } from './site-headers.mjs';

const dist = fileURLToPath(new URL('../../web/dist/', import.meta.url));
const www = fileURLToPath(new URL('../www/', import.meta.url));

if (!existsSync(`${dist}index.html`) || !existsSync(`${dist}sw.js`)) {
  console.error('Site absent : lancez d’abord `pnpm --filter @panel/web run build`.');
  process.exit(1);
}
rmSync(www, { recursive: true, force: true });
cpSync(dist, www, { recursive: true });
rmSync(`${www}_headers`);
writeFileSync(
  `${www}headers.json`,
  JSON.stringify(parseHeaders(readFileSync(`${dist}_headers`, 'utf8'))),
);
