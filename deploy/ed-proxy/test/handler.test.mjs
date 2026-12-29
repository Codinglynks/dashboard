import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createHandler } from '../handler.mjs';

const KEY = 'cle-de-test-0123456789-abcdefghij';

/** Faux École Directe : enregistre les requêtes reçues. */
function fakeFetch() {
  const seen = [];
  const impl = async (target, init) => {
    seen.push({ url: String(target), init });
    const headers = new Headers({
      'content-type': 'application/json',
      'x-token': 'tok-renew',
      'x-secret-interne': 'ne-doit-pas-fuiter',
    });
    headers.append('set-cookie', 'GTK=gtk-value; Path=/; Secure');
    headers.append('set-cookie', 'AUTRE=1; Path=/');
    return new Response('{"code":200}', { status: 200, headers });
  };
  return { impl, seen };
}

const req = (path, init = {}) => new Request(`https://relais.example${path}`, init);

describe('handler (serverless)', () => {
  it('refuse sans clé et ne contacte pas École Directe', async () => {
    const f = fakeFetch();
    const h = createHandler({ relayKey: KEY, fetchImpl: f.impl, log: () => {} });
    assert.equal((await h(req('/v3/login.awp'))).status, 401);
    assert.equal(
      (await h(req('/v3/login.awp', { headers: { 'x-relay-key': 'faux' } }))).status,
      401,
    );
    assert.equal(f.seen.length, 0);
  });

  it('relaie un POST /v3/ avec les seuls en-têtes autorisés', async () => {
    const f = fakeFetch();
    const h = createHandler({ relayKey: KEY, fetchImpl: f.impl, log: () => {} });
    const res = await h(
      req('/v3/login.awp?v=4.75.0', {
        method: 'POST',
        headers: { 'x-relay-key': KEY, 'x-token': 't', 'x-autre': 'non' },
        body: 'data={}',
      }),
    );
    assert.equal(res.status, 200);
    assert.equal(await res.text(), '{"code":200}');
    assert.equal(res.headers.get('x-token'), 'tok-renew');
    assert.equal(res.headers.get('x-secret-interne'), null);
    assert.deepEqual(res.headers.getSetCookie(), [
      'GTK=gtk-value; Path=/; Secure',
      'AUTRE=1; Path=/',
    ]);
    const sent = f.seen[0];
    assert.equal(sent.url, 'https://api.ecoledirecte.com/v3/login.awp?v=4.75.0');
    assert.equal(sent.init.headers['x-token'], 't');
    assert.equal(sent.init.headers['x-relay-key'], undefined);
    assert.equal(sent.init.headers['x-autre'], undefined);
  });

  it('limite la destination, la méthode, le corps et le débit', async () => {
    const f = fakeFetch();
    const h = createHandler({
      relayKey: KEY,
      fetchImpl: f.impl,
      rateLimitPerMinute: 2,
      maxBodyBytes: 10,
      log: () => {},
    });
    const auth = { 'x-relay-key': KEY };
    assert.equal((await h(req('/v2/x', { headers: auth }), 'a')).status, 404);
    assert.equal((await h(req('/v3/..%2fadmin', { headers: auth }), 'e')).status, 404);
    assert.equal((await h(req('/v3/x', { method: 'PUT', headers: auth }), 'b')).status, 405);
    const big = { method: 'POST', headers: auth, body: 'x'.repeat(11) };
    assert.equal((await h(req('/v3/x', big), 'c')).status, 413);
    await h(req('/v3/x', { headers: auth }), 'd');
    await h(req('/v3/x', { headers: auth }), 'd');
    assert.equal((await h(req('/v3/x', { headers: auth }), 'd')).status, 429);
    assert.equal((await h(req('/healthz'))).status, 200);
  });

  it('exige une clé suffisamment longue', () => {
    assert.throws(() => createHandler({ relayKey: 'court' }));
  });
});
