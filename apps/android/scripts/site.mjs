#!/usr/bin/env node
/**
 * Site affiché par l'application : remplace `server.url` avant `sync`. Sans cette étape (release), la production.
 *   site.mjs nightly             # aperçu « nightly », déployé par Cloudflare à chaque push sur dev
 *   site.mjs branche <branche>   # aperçu de la branche d'une pull request ; la production s'il ne répond pas
 * Les mises à jour restent lues en production (`plugins.PanelUpdate.origin`), même si l'aperçu est en panne.
 */
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { previewUrl } from './release-lib.mjs';

/** L'aperçu se construit en même temps que l'APK : jusqu'à 5 minutes d'attente. */
const ATTEMPTS = 20;
const DELAY_MS = 15_000;

const file = new URL('../capacitor.config.json', import.meta.url);
const config = JSON.parse(readFileSync(file, 'utf8'));

async function isOnline(url) {
  try {
    const res = await fetch(`${url}/version.json`, { signal: AbortSignal.timeout(10_000) });
    return res.ok && Boolean((await res.json()).build);
  } catch {
    return false;
  }
}

async function waitFor(url) {
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    if (await isOnline(url)) return true;
    if (attempt < ATTEMPTS) await sleep(DELAY_MS);
  }
  return false;
}

const [command, branch] = process.argv.slice(2);
if (command === 'nightly') {
  config.server.url = previewUrl(config.server.url, 'nightly');
} else if (command === 'branche' && branch) {
  const url = previewUrl(config.server.url, branch);
  if (await waitFor(url)) config.server.url = url;
  else console.log(`::warning::Aperçu introuvable (${url}) : l'APK affiche la production.`);
} else {
  console.error('Usage : site.mjs nightly | site.mjs branche <branche>');
  process.exit(1);
}

writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
console.log(config.server.url);
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `url=${config.server.url}\n`);
}
