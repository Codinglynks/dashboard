/**
 * Version « fetch standard » du relais (même logique que server.mjs) : pour les hébergeurs serverless
 * comme Netlify Functions, qui appellent `handler(request, clientIp)` au lieu d'un serveur http Node.
 * Sans dépendance : WebCrypto et fetch uniquement (Node >= 20).
 *
 * Sécurité identique à server.mjs : clé `x-relay-key` comparée en temps constant, destination FIXE,
 * chemins `/v3/` uniquement, en-têtes filtrés, corps et débit limités, aucune donnée journalisée.
 *
 * WireGuard : si le Worker envoie un `.conf` (base64, en-tête `x-relay-wireguard`), la requête sort par ce serveur
 * et la réponse porte `x-relay-tunnel: wireguard`. Tunnel en échec = 523, jamais de repli en direct.
 */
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

const encoder = new TextEncoder();
const sha256 = async (s) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(s)));

function equalBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

function json(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...headers,
    },
  });
}

/** Chemin sans identifiants numériques, pour des logs sans donnée personnelle. */
const logPath = (p) => p.replace(/\/\d+(?=\/|$)/g, '/:id');

/** Chemin École Directe reconstruit, segments simples uniquement ; `null` s'il est hors de `/v3/`. */
function upstreamPath(pathname) {
  if (!/^\/v3(?:\/[\w.-]+)+$/.test(pathname)) return null;
  const segments = pathname.split('/').slice(2);
  return `/v3/${segments.map((segment) => encodeURIComponent(segment)).join('/')}`;
}

export function createHandler(options = {}) {
  const {
    relayKey,
    upstream = 'https://api.ecoledirecte.com',
    rateLimitPerMinute = 120,
    maxBodyBytes = 64 * 1024,
    maxResponseBytes = 5 * 1024 * 1024,
    timeoutMs = 20_000,
    fetchImpl = fetch,
    tunnelFetch,
    log = (line) => console.log(line),
  } = options;

  if (typeof relayKey !== 'string' || relayKey.length < 24) {
    throw new Error('RELAY_KEY est obligatoire (24 caractères minimum)');
  }
  const keyHash = sha256(relayKey);
  const upstreamOrigin = new URL(upstream).origin;
  const hits = new Map(); // ip -> { windowStart, count }

  function rateLimited(ip) {
    const now = Date.now();
    if (hits.size > 10_000) {
      for (const [k, h] of hits) if (now - h.windowStart >= 60_000) hits.delete(k);
    }
    const h = hits.get(ip);
    if (!h || now - h.windowStart >= 60_000) {
      hits.set(ip, { windowStart: now, count: 1 });
      return false;
    }
    h.count += 1;
    return h.count > rateLimitPerMinute;
  }

  async function handle(req, ip) {
    const url = new URL(req.url);
    if (url.pathname === '/healthz' && req.method === 'GET') return json(200, { ok: true });

    // 1. Authentification (avant toute autre chose : un inconnu n'apprend rien).
    const given = req.headers.get('x-relay-key');
    if (given === null || !equalBytes(await sha256(given), await keyHash)) {
      return json(401, { error: 'unauthorized' });
    }

    // 2. Débit.
    if (rateLimited(ip)) return json(429, { error: 'rate_limited' }, { 'retry-after': '60' });

    // 3. Méthode et destination : GET/POST vers /v3/ uniquement, hôte fixe.
    if (req.method !== 'GET' && req.method !== 'POST') {
      return json(405, { error: 'method_not_allowed' });
    }
    const upstreamPathname = upstreamPath(url.pathname);
    if (upstreamPathname === null) {
      return json(404, { error: 'not_found' });
    }

    // 4. Corps.
    let body;
    if (req.method === 'POST') {
      const buf = new Uint8Array(await req.arrayBuffer());
      if (buf.length > maxBodyBytes) return json(413, { error: 'payload_too_large' });
      body = buf;
    }

    // 5. Requête amont avec en-têtes autorisés uniquement.
    const headers = { 'user-agent': DEFAULT_UA }; // remplacé par celui du Worker s'il en envoie un
    for (const name of REQUEST_HEADERS) {
      const v = req.headers.get(name);
      if (v !== null) headers[name] = v;
    }
    const wireguard = req.headers.get('x-relay-wireguard');
    if (wireguard !== null && !tunnelFetch) return json(523, { error: 'tunnel_unsupported' });
    const target = `${upstreamOrigin}${upstreamPathname}${url.search}`;
    const init = {
      method: req.method,
      headers,
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    };
    let upstreamRes;
    try {
      upstreamRes =
        wireguard === null
          ? await fetchImpl(target, init)
          : await tunnelFetch(Buffer.from(wireguard, 'base64').toString('utf8'), target, init);
    } catch (err) {
      if (err instanceof Error && err.name === 'TunnelError') {
        log(`wireguard : ${err.message}`);
        return json(523, { error: 'tunnel_failed' });
      }
      const timeout = err instanceof Error && err.name === 'TimeoutError';
      return json(timeout ? 504 : 502, {
        error: timeout ? 'upstream_timeout' : 'upstream_unreachable',
      });
    }

    const buf = await upstreamRes.arrayBuffer();
    if (buf.byteLength > maxResponseBytes) {
      return json(502, { error: 'upstream_response_too_large' });
    }
    const out = new Headers({ 'cache-control': 'no-store' });
    if (wireguard !== null) out.set('x-relay-tunnel', 'wireguard');
    for (const name of RESPONSE_HEADERS) {
      const v = upstreamRes.headers.get(name);
      if (v) out.set(name, v);
    }
    for (const c of upstreamRes.headers.getSetCookie?.() ?? []) out.append('set-cookie', c);
    return new Response(buf, { status: upstreamRes.status, headers: out });
  }

  return async function handler(req, ip = 'unknown') {
    const started = Date.now();
    let res;
    try {
      res = await handle(req, ip);
    } catch {
      res = json(500, { error: 'internal_error' });
    }
    log(
      `${new Date().toISOString()} ${req.method} ${logPath(new URL(req.url).pathname)} -> ${res.status} ${Date.now() - started}ms`,
    );
    return res;
  };
}
