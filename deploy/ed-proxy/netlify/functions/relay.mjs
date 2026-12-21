/**
 * Fonction Netlify du relais (voir README, § « Sans VPS »). Netlify Functions tourne sur AWS Lambda :
 * des IP hors Cloudflare. Variable d'environnement obligatoire : RELAY_KEY (= secret ED_RELAY_KEY du Worker).
 */
import { createHandler } from '../../handler.mjs';

const handler = createHandler({
  relayKey: process.env.RELAY_KEY,
  upstream: process.env.UPSTREAM_URL ?? 'https://api.ecoledirecte.com',
  rateLimitPerMinute: Number(process.env.RATE_LIMIT_PER_MINUTE ?? 120),
  // Une fonction Netlify est coupée à 10 s : répondre 504 proprement avant.
  timeoutMs: 9_000,
});

export default (req, context) => handler(req, context.ip);

export const config = { path: ['/v3/*', '/healthz'] };
