/**
 * Fonction Netlify du relais (voir README, § « Sans VPS »). Netlify Functions tourne sur AWS Lambda :
 * des IP hors Cloudflare. Variable d'environnement obligatoire : RELAY_KEY (= secret ED_RELAY_KEY du Worker).
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHandler } from '../../handler.mjs';
import { createTunnelFetch } from '../../tunnel.mjs';

// Compilé par le build (netlify.toml) et joint à la fonction ; son dossier dépend de la façon dont Netlify l'empaquette.
const binary = [
  fileURLToPath(new URL('../../bin/wireguard-tunnel', import.meta.url)),
  resolve('bin/wireguard-tunnel'),
  resolve('deploy/ed-proxy/bin/wireguard-tunnel'),
].find((path) => existsSync(path));

const handler = createHandler({
  relayKey: process.env.RELAY_KEY,
  upstream: process.env.UPSTREAM_URL ?? 'https://api.ecoledirecte.com',
  rateLimitPerMinute: Number(process.env.RATE_LIMIT_PER_MINUTE ?? 120),
  // Une fonction Netlify est coupée à 10 s : répondre 504 proprement avant.
  timeoutMs: 9_000,
  tunnelFetch: createTunnelFetch({ binary: binary ?? 'wireguard-tunnel' }),
});

export default (req, context) => handler(req, context.ip);

export const config = { path: ['/v3/*', '/healthz'] };
