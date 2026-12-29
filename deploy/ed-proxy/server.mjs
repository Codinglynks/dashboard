#!/usr/bin/env node
/**
 * ed-proxy — petit relais HTTPS vers l'API École Directe, à héberger sur une IP « normale » (VPS).
 *
 * École Directe refuse les requêtes issues des IP de Cloudflare Workers. Le Worker `panel-api` appelle donc
 * ce relais, qui retransmet `/v3/*` vers https://api.ecoledirecte.com/v3/*. Sans dépendance (Node >= 20).
 *
 * Sécurité :
 *  - clé secrète obligatoire (en-tête `x-relay-key`), comparée en temps constant ;
 *  - destination FIXE (UPSTREAM_URL) et chemins limités à `/v3/` : ce n'est pas un proxy ouvert ;
 *  - seuls quelques en-têtes sont transmis dans les deux sens ; taille de corps et débit limités ;
 *  - aucun corps, en-tête, identifiant ni jeton n'est journalisé.
 * À placer derrière un reverse proxy TLS (Caddy, voir README) : il ne parle qu'en HTTP clair sur 127.0.0.1.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import http from 'node:http';

const REQUEST_HEADERS = [
  'content-type',
  'accept',
  'accept-language',
  'origin',
  'referer',
  'user-agent',
  'x-token',
  'x-gtk',
  '2fa-token',
  'cookie',
];
const RESPONSE_HEADERS = ['content-type', 'x-token', 'x-code', '2fa-token'];
const DEFAULT_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

const sha256 = (s) => createHash('sha256').update(s).digest();

function send(res, status, body, headers = {}) {
  const payload = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...headers,
  });
  res.end(payload);
}

/** Chemin sans identifiants numériques, pour des logs sans donnée personnelle. */
const logPath = (p) => p.replace(/\/\d+(?=\/|$)/g, '/:id');

/** Chemin École Directe reconstruit, segments simples uniquement ; `null` s'il est hors de `/v3/`. */
function upstreamPath(pathname) {
  if (!/^\/v3(?:\/[\w.-]+)+$/.test(pathname)) return null;
  const segments = pathname.split('/').slice(2);
  return `/v3/${segments.map((segment) => encodeURIComponent(segment)).join('/')}`;
}

export function createProxy(options = {}) {
  const {
    relayKey,
    upstream = 'https://api.ecoledirecte.com',
    rateLimitPerMinute = 120,
    maxBodyBytes = 64 * 1024,
    maxResponseBytes = 5 * 1024 * 1024,
    timeoutMs = 20_000,
    trustProxy = false,
    fetchImpl = fetch,
    log = (line) => console.log(line),
  } = options;

  if (typeof relayKey !== 'string' || relayKey.length < 24) {
    throw new Error('RELAY_KEY est obligatoire (24 caractères minimum)');
  }
  const keyHash = sha256(relayKey);
  const upstreamOrigin = new URL(upstream).origin;
  const hits = new Map(); // ip -> { windowStart, count }

  const sweep = setInterval(() => {
    const cutoff = Date.now() - 120_000;
    for (const [ip, h] of hits) if (h.windowStart < cutoff) hits.delete(ip);
  }, 60_000);
  sweep.unref();

  function clientIp(req) {
    if (trustProxy) {
      const fwd = req.headers['x-forwarded-for'];
      if (typeof fwd === 'string' && fwd) return fwd.split(',')[0].trim();
    }
    return req.socket.remoteAddress ?? 'unknown';
  }

  function rateLimited(ip) {
    const now = Date.now();
    const h = hits.get(ip);
    if (!h || now - h.windowStart >= 60_000) {
      hits.set(ip, { windowStart: now, count: 1 });
      return false;
    }
    h.count += 1;
    return h.count > rateLimitPerMinute;
  }

  async function readBody(req) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > maxBodyBytes) return null;
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  const server = http.createServer(async (req, res) => {
    const started = Date.now();
    let status = 500;
    let path = '-';
    try {
      // Cible de requête « origin-form » uniquement : `//hote/…` ou `http://…` sont refusés.
      const rawUrl = req.url ?? '/';
      if (!rawUrl.startsWith('/') || rawUrl.startsWith('//')) {
        status = 404;
        return send(res, 404, { error: 'not_found' });
      }
      const url = new URL(rawUrl, 'http://relay.local');
      path = logPath(url.pathname);

      if (url.pathname === '/healthz' && req.method === 'GET') {
        status = 200;
        return send(res, 200, { ok: true });
      }

      // 1. Authentification (avant toute autre chose : un inconnu n'apprend rien).
      const given = req.headers['x-relay-key'];
      const ok = typeof given === 'string' && timingSafeEqual(sha256(given), keyHash);
      if (!ok) {
        status = 401;
        return send(res, 401, { error: 'unauthorized' });
      }

      // 2. Débit.
      if (rateLimited(clientIp(req))) {
        status = 429;
        return send(res, 429, { error: 'rate_limited' }, { 'retry-after': '60' });
      }

      // 3. Méthode et destination : GET/POST vers /v3/ uniquement, hôte fixe.
      if (req.method !== 'GET' && req.method !== 'POST') {
        status = 405;
        return send(res, 405, { error: 'method_not_allowed' });
      }
      const upstreamPathname = upstreamPath(url.pathname);
      if (upstreamPathname === null) {
        status = 404;
        return send(res, 404, { error: 'not_found' });
      }

      // 4. Corps.
      let body;
      if (req.method === 'POST') {
        body = await readBody(req);
        if (body === null) {
          status = 413;
          return send(res, 413, { error: 'payload_too_large' });
        }
      }

      // 5. Requête amont avec en-têtes autorisés uniquement.
      const headers = { 'user-agent': DEFAULT_UA }; // remplacé par celui du Worker s'il en envoie un
      for (const name of REQUEST_HEADERS) {
        const v = req.headers[name];
        if (typeof v === 'string') headers[name] = v;
      }
      let upstreamRes;
      try {
        upstreamRes = await fetchImpl(`${upstreamOrigin}${upstreamPathname}${url.search}`, {
          method: req.method,
          headers,
          body,
          redirect: 'manual',
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (err) {
        const timeout = err instanceof Error && err.name === 'TimeoutError';
        status = timeout ? 504 : 502;
        return send(res, status, { error: timeout ? 'upstream_timeout' : 'upstream_unreachable' });
      }

      const buf = Buffer.from(await upstreamRes.arrayBuffer());
      if (buf.length > maxResponseBytes) {
        status = 502;
        return send(res, 502, { error: 'upstream_response_too_large' });
      }
      const out = { 'cache-control': 'no-store' };
      for (const name of RESPONSE_HEADERS) {
        const v = upstreamRes.headers.get(name);
        if (v) out[name] = v;
      }
      const cookies = upstreamRes.headers.getSetCookie?.() ?? [];
      if (cookies.length > 0) out['set-cookie'] = cookies;
      status = upstreamRes.status;
      res.writeHead(status, out);
      res.end(buf);
    } catch {
      status = 500;
      if (!res.headersSent) send(res, 500, { error: 'internal_error' });
      else res.end();
    } finally {
      log(
        `${new Date().toISOString()} ${req.method} ${path} -> ${status} ${Date.now() - started}ms`,
      );
    }
  });

  server.on('close', () => clearInterval(sweep));
  return server;
}

// Lancement direct : `node server.mjs`
if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.PORT ?? 18080);
  const host = process.env.HOST ?? '127.0.0.1';
  const server = createProxy({
    relayKey: process.env.RELAY_KEY,
    upstream: process.env.UPSTREAM_URL ?? 'https://api.ecoledirecte.com',
    rateLimitPerMinute: Number(process.env.RATE_LIMIT_PER_MINUTE ?? 120),
    trustProxy: process.env.TRUST_PROXY === '1',
  });
  server.listen(port, host, () => console.log(`ed-proxy en écoute sur http://${host}:${port}`));
  const stop = () => server.close(() => process.exit(0));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
