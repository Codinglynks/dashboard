/* global Deno */
/**
 * Point d'entrée Deno Deploy du relais (voir README, § relais École Directe).
 * Variable d'environnement obligatoire : RELAY_KEY (même valeur que le secret ED_RELAY_KEY du Worker).
 */
import { createHandler } from './handler.mjs';

const handler = createHandler({
  relayKey: Deno.env.get('RELAY_KEY'),
  upstream: Deno.env.get('UPSTREAM_URL') ?? 'https://api.ecoledirecte.com',
  rateLimitPerMinute: Number(Deno.env.get('RATE_LIMIT_PER_MINUTE') ?? 120),
});

Deno.serve((req, info) => handler(req, info.remoteAddr.hostname));
