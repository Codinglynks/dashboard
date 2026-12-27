#!/usr/bin/env node
/**
 * Espace KV des APK, par l'API de Cloudflare (workflow android.yml) :
 *   kv.mjs get <clé> <fichier>    # n'écrit rien si la clé n'existe pas
 *   kv.mjs put <clé> <fichier>
 *   kv.mjs keys <préfixe>         # une clé par ligne
 *   kv.mjs delete <clé>
 * Le jeton est lu dans CLOUDFLARE_API_TOKEN ; l'espace est celui du binding de l'API (apps/api/wrangler.toml).
 */
import { readFileSync, writeFileSync } from 'node:fs';

const { CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN } = process.env;
const config = readFileSync(new URL('../../api/wrangler.toml', import.meta.url), 'utf8');
const namespace = /binding = "ANDROID_RELEASES"\nid = "([0-9a-f]{32})"/.exec(config)?.[1];
if (!namespace) throw new Error('Espace KV introuvable dans apps/api/wrangler.toml');
const base = `https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/storage/kv/namespaces/${namespace}`;

async function call(method, path, body) {
  const res = await fetch(base + path, {
    method,
    body,
    headers: { Authorization: `Bearer ${CLOUDFLARE_API_TOKEN}` },
  });
  if (res.ok || (method === 'GET' && res.status === 404)) return res;
  throw new Error(`Cloudflare ${res.status} (${method} ${path}) : ${await res.text()}`);
}

const [command, key, file] = process.argv.slice(2);
const value = `/values/${encodeURIComponent(key)}`;
switch (command) {
  case 'get': {
    const res = await call('GET', value);
    if (res.ok) writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    break;
  }
  case 'put':
    await call('PUT', value, readFileSync(file));
    break;
  case 'keys': {
    const { result } = await (
      await call('GET', `/keys?limit=1000&prefix=${encodeURIComponent(key)}`)
    ).json();
    for (const { name } of result) console.log(name);
    break;
  }
  case 'delete':
    await call('DELETE', value);
    break;
  default:
    console.error(`Commande inconnue : ${command ?? '(aucune)'}`);
    process.exit(1);
}
