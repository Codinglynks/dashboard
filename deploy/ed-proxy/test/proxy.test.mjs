import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createProxy } from '../server.mjs';

const KEY = 'cle-de-test-0123456789-abcdefghij';

/** Faux École Directe : enregistre les requêtes reçues. */
function fakeUpstream() {
  const seen = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      seen.push({
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: Buffer.concat(chunks).toString(),
      });
      if (req.url.startsWith('/v3/login.awp')) {
        res.writeHead(200, {
          'content-type': 'application/json',
          'x-token': 'tok-renew',
          '2fa-token': 'tok-2fa',
          'set-cookie': ['GTK=gtk-value; Path=/; Secure', 'AUTRE=1; Path=/'],
          'x-secret-interne': 'ne-doit-pas-fuiter',
        });
        res.end('{"code":200}');
      } else if (req.url.startsWith('/v3/gros')) {
        res.writeHead(200);
        res.end(Buffer.alloc(2048, 'a'));
      } else {
        res.writeHead(404);
        res.end('nope');
      }
    });
  });
  return { server, seen };
}

const listen = (server) =>
  new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port)));

describe('ed-proxy', () => {
  let up, upPort, proxy, port, logs;
  const call = (path, init = {}) =>
    fetch(`http://127.0.0.1:${port}${path}`, {
      ...init,
      headers: { 'x-relay-key': KEY, ...(init.headers ?? {}) },
    });

  before(async () => {
    up = fakeUpstream();
    upPort = await listen(up.server);
    logs = [];
    proxy = createProxy({
      relayKey: KEY,
      upstream: `http://127.0.0.1:${upPort}`,
      rateLimitPerMinute: 1000,
      maxBodyBytes: 1024,
      maxResponseBytes: 1024,
      log: (l) => logs.push(l),
    });
    port = await listen(proxy);
  });
  after(() => {
    proxy.close();
    up.server.close();
  });

  it('exige une clé de 24 caractères minimum', () => {
    assert.throws(() => createProxy({ relayKey: 'court' }), /RELAY_KEY/);
    assert.throws(() => createProxy({}), /RELAY_KEY/);
  });

  it('répond au healthcheck sans clé', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/healthz`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
  });

  it('refuse sans clé ou avec une mauvaise clé (401), sans toucher au serveur amont', async () => {
    const before = up.seen.length;
    const none = await fetch(`http://127.0.0.1:${port}/v3/login.awp`, {
      method: 'POST',
      body: 'x',
    });
    const bad = await fetch(`http://127.0.0.1:${port}/v3/login.awp`, {
      method: 'POST',
      body: 'x',
      headers: { 'x-relay-key': 'mauvaise' },
    });
    assert.equal(none.status, 401);
    assert.equal(bad.status, 401);
    assert.equal(up.seen.length, before);
  });

  it('retransmet le POST (corps + en-têtes autorisés) et renvoie x-token, 2fa-token et les cookies', async () => {
    const res = await call('/v3/login.awp?v=4.75.0', {
      method: 'POST',
      body: 'data=%7B%22identifiant%22%3A%22x%22%7D',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'x-token': 'tok-in',
        'x-gtk': 'gtk-in',
        cookie: 'GTK=gtk-in',
        'user-agent': 'Mozilla/5.0 (test) EDMOBILE',
        origin: 'https://www.ecoledirecte.com',
        referer: 'https://www.ecoledirecte.com/',
        'accept-language': 'fr-FR',
        '2fa-token': 'tok-2fa-in',
        authorization: 'Bearer ne-pas-transmettre',
        'x-forwarded-for': '1.2.3.4',
      },
    });
    assert.equal(res.status, 200);
    assert.equal(await res.text(), '{"code":200}');
    assert.equal(res.headers.get('x-token'), 'tok-renew');
    assert.equal(res.headers.get('2fa-token'), 'tok-2fa');
    assert.ok(res.headers.getSetCookie().some((c) => c.startsWith('GTK=gtk-value')));
    assert.equal(res.headers.get('x-secret-interne'), null);

    const got = up.seen.at(-1);
    assert.equal(got.method, 'POST');
    assert.equal(got.url, '/v3/login.awp?v=4.75.0');
    assert.equal(got.body, 'data=%7B%22identifiant%22%3A%22x%22%7D');
    assert.equal(got.headers['x-token'], 'tok-in');
    assert.equal(got.headers['x-gtk'], 'gtk-in');
    assert.equal(got.headers.cookie, 'GTK=gtk-in');
    assert.equal(got.headers['x-relay-key'], undefined); // la clé ne va jamais à École Directe
    assert.equal(got.headers.authorization, undefined);
    assert.equal(got.headers['x-forwarded-for'], undefined);
    assert.equal(got.headers['user-agent'], 'Mozilla/5.0 (test) EDMOBILE'); // celui du Worker est conservé
    assert.equal(got.headers.origin, 'https://www.ecoledirecte.com');
    assert.equal(got.headers.referer, 'https://www.ecoledirecte.com/');
    assert.equal(got.headers['accept-language'], 'fr-FR');
    assert.equal(got.headers['2fa-token'], 'tok-2fa-in');
  });

  it("n'est pas un proxy ouvert : chemins hors /v3/, traversées et méthodes refusés", async () => {
    const before = up.seen.length;
    assert.equal((await call('/etc/passwd')).status, 404);
    assert.equal((await call('/v4/login.awp')).status, 404);
    assert.equal((await call('/v3/../admin')).status, 404);
    assert.equal((await call('//evil.example/v3/x')).status, 404);
    assert.equal((await call('/v3/%2e%2e%2fadmin')).status, 404);
    assert.equal((await call('/v3//evil.example')).status, 404);
    assert.equal((await call('/v3/x', { method: 'DELETE' })).status, 405);
    assert.equal(up.seen.length, before);
  });

  it('limite la taille des corps (413) et des réponses (502)', async () => {
    const big = await call('/v3/login.awp', { method: 'POST', body: 'a'.repeat(2048) });
    assert.equal(big.status, 413);
    const huge = await call('/v3/gros.awp', { method: 'GET' });
    assert.equal(huge.status, 502);
  });

  it('renvoie le statut amont tel quel (404) et 502 si École Directe est injoignable', async () => {
    assert.equal((await call('/v3/inconnu.awp')).status, 404);
    const dead = createProxy({ relayKey: KEY, upstream: 'http://127.0.0.1:1', log: () => {} });
    const p = await listen(dead);
    const res = await fetch(`http://127.0.0.1:${p}/v3/login.awp`, {
      method: 'POST',
      body: 'x',
      headers: { 'x-relay-key': KEY },
    });
    assert.equal(res.status, 502);
    assert.deepEqual(await res.json(), { error: 'upstream_unreachable' });
    dead.close();
  });

  it('applique un rate limit par IP', async () => {
    const limited = createProxy({
      relayKey: KEY,
      upstream: `http://127.0.0.1:${upPort}`,
      rateLimitPerMinute: 3,
      log: () => {},
    });
    const p = await listen(limited);
    const codes = [];
    for (let i = 0; i < 5; i++) {
      codes.push(
        (
          await fetch(`http://127.0.0.1:${p}/v3/login.awp`, {
            method: 'POST',
            body: 'x',
            headers: { 'x-relay-key': KEY },
          })
        ).status,
      );
    }
    assert.deepEqual(codes, [200, 200, 200, 429, 429]);
    limited.close();
  });

  it('ne journalise ni corps, ni clé, ni identifiants, ni jetons', async () => {
    await call('/v3/Eleves/4242/notes.awp?token=SECRET', {
      method: 'POST',
      body: 'data=motdepasse-secret',
      headers: { 'x-token': 'tok-secret' },
    });
    const dump = logs.join('\n');
    assert.ok(dump.length > 0);
    for (const secret of [KEY, 'motdepasse-secret', 'tok-secret', 'SECRET', '4242']) {
      assert.ok(!dump.includes(secret), `fuite de « ${secret} » dans les logs`);
    }
    assert.match(dump, /POST \/v3\/Eleves\/:id\/notes\.awp -> 404/);
  });
});
