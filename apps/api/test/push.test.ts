import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isPushEndpoint, type PushMessage } from '@panel/shared';
import { runScheduled } from '../src/cron';
import { b64UrlToBytes, bytesToB64Url } from '../src/lib/crypto';
import { encryptPayload } from '../src/lib/webpush';
import { CRON_AI, CRON_ED, CRON_GMAIL } from '../src/services/cron-sync';
import { listSubscriptions } from '../src/db/push';
import {
  gradesMessage,
  homeworkMessage,
  mailsMessage,
  reminderMessage,
  getPushStatus,
  vapidKeys,
} from '../src/services/push';
import { reencrypt } from '../src/services/reencrypt';
import {
  bootstrapAdmin,
  Client,
  connectGoogle,
  PASSWORD,
  registerUser,
  resetDb,
  userIdOf,
} from './helpers';
import {
  compose,
  edHandler,
  gmailHandler,
  googleOAuthHandler,
  installFetchMock,
  json,
  newEdState,
  newGmailState,
  newGoogleState,
  SCOPE,
  type MockHandler,
} from './mocks';

const controller = (cron: string) => ({ cron }) as unknown as ScheduledController;
const EC = { name: 'ECDH', namedCurve: 'P-256' } as const;
const utf8 = (s: string) => new TextEncoder().encode(s);

/** Clés de l'exemple de la RFC 8291 (annexe A). */
const RFC = {
  p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  clientPrivate: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  serverPublic:
    'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  serverPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  plain: 'When I grow up, I want to be a watermelon',
  encrypted:
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
};

function jwk(publicKey: string, d?: string): JsonWebKey {
  const raw = b64UrlToBytes(publicKey);
  return {
    kty: 'EC',
    crv: 'P-256',
    x: bytesToB64Url(raw.slice(1, 33)),
    y: bytesToB64Url(raw.slice(33)),
    ...(d ? { d } : {}),
  };
}
const importKey = (key: JsonWebKey, usages: string[]) =>
  crypto.subtle.importKey('jwk', key, EC, true, usages);

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const params = { name: 'HKDF', hash: 'SHA-256', salt, info };
  return new Uint8Array(await crypto.subtle.deriveBits(params, key, bytes * 8));
}

/** Déchiffre comme le fait le navigateur, avec la clé privée de l'exemple de la RFC. */
async function decrypt(body: Uint8Array): Promise<string> {
  const salt = body.slice(0, 16);
  const serverPublic = body.slice(21, 21 + body[20]!);
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: 'ECDH',
        public: await crypto.subtle.importKey('raw', serverPublic, EC, false, []),
      } as any,
      await importKey(jwk(RFC.p256dh, RFC.clientPrivate), ['deriveBits']),
      256,
    ),
  );
  const info = new Uint8Array([
    ...utf8('WebPush: info\0'),
    ...b64UrlToBytes(RFC.p256dh),
    ...serverPublic,
  ]);
  const ikm = await hkdf(b64UrlToBytes(RFC.auth), shared, info, 32);
  const cek = await hkdf(salt, ikm, utf8('Content-Encoding: aes128gcm\0'), 16);
  const iv = await hkdf(salt, ikm, utf8('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, body.slice(21 + body[20]!)),
  );
  expect(plain.at(-1)).toBe(2);
  return new TextDecoder().decode(plain.slice(0, -1));
}

const endpoint = (name: string) => `https://fcm.googleapis.com/fcm/send/${name}`;
const subscription = (name: string) => ({
  endpoint: endpoint(name),
  keys: { p256dh: RFC.p256dh, auth: RFC.auth },
});

interface Delivery {
  to: string;
  headers: Headers;
  message: PushMessage;
}

/** Faux service push : garde les notifications déchiffrées. `status` : réponse pour un appareil donné. */
function pushService(status: Record<string, number> = {}) {
  const deliveries: Delivery[] = [];
  let mock: ReturnType<typeof installFetchMock> | undefined;
  const handler: MockHandler = async (call) => {
    if (call.url.hostname !== 'fcm.googleapis.com') return undefined;
    const to = call.url.pathname.split('/').at(-1)!;
    const message = JSON.parse(await decrypt(call.bytes)) as PushMessage;
    deliveries.push({ to, headers: call.headers, message });
    return new Response(null, { status: status[to] ?? 201 });
  };
  const install = (...handlers: MockHandler[]) => {
    mock?.restore();
    mock = installFetchMock(compose(handler, ...handlers));
  };
  return { deliveries, install, restore: () => mock?.restore() };
}

let push = pushService();
beforeEach(async () => {
  await resetDb();
  push = pushService();
});
afterEach(() => {
  push.restore();
  vi.useRealTimers();
});

const subscribe = (c: Client, name: string) => c.put('/api/push/subscription', subscription(name));
const countDevices = async () =>
  (await env.DB.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').first<{ n: number }>())!.n;
const today = () => new Date().toISOString().slice(0, 10);

describe('chiffrement Web Push', () => {
  it('reproduit l’exemple de la RFC 8291', async () => {
    const serverKeys = {
      publicKey: await importKey(jwk(RFC.serverPublic), []),
      privateKey: await importKey(jwk(RFC.serverPublic, RFC.serverPrivate), ['deriveBits']),
    } as CryptoKeyPair;
    const body = await encryptPayload(
      utf8(RFC.plain),
      { p256dh: RFC.p256dh, auth: RFC.auth },
      { salt: b64UrlToBytes(RFC.salt), serverKeys },
    );
    expect(bytesToB64Url(body)).toBe(RFC.encrypted);
    expect(await decrypt(body)).toBe(RFC.plain);
  });

  it('garde les mêmes clés VAPID, chiffrées, et les remplace si elles sont illisibles', async () => {
    const [a, b] = await Promise.all([vapidKeys(env), vapidKeys(env)]);
    expect(a.publicKey).toBe(b.publicKey);
    const row = await env.DB.prepare("SELECT value FROM app_state WHERE key = 'vapid'").first<{
      value: string;
    }>();
    expect(row!.value).toMatch(/^v2\./);
    const other = { ...env, ENCRYPTION_KEY: btoa('x'.repeat(32)) } as typeof env;
    expect((await vapidKeys(other)).publicKey).not.toBe(a.publicKey);
  });
});

describe('adresses d’envoi', () => {
  it('n’accepte que les services push des navigateurs', () => {
    for (const ok of [
      endpoint('a'),
      'https://updates.push.services.mozilla.com/wpush/v2/x',
      'https://wns2-par02p.notify.windows.com/w/?token=x',
      'https://web.push.apple.com/x',
    ]) {
      expect(isPushEndpoint(ok), ok).toBe(true);
    }
    for (const ko of [
      'http://fcm.googleapis.com/x',
      'https://fcm.googleapis.com:8443/x',
      'https://u:p@fcm.googleapis.com/x',
      'https://fcm.googleapis.com.evil.test/x',
      'https://evilpush.apple.com/x',
      'https://127.0.0.1/x',
      'x',
    ]) {
      expect(isPushEndpoint(ko), ko).toBe(false);
    }
  });

  it('refuse un abonnement vers une autre adresse', async () => {
    const c = await bootstrapAdmin();
    const res = await c.put('/api/push/subscription', {
      ...subscription('a'),
      endpoint: 'https://example.com/push',
    });
    expect(res.status).toBe(400);
    expect(await countDevices()).toBe(0);
  });
});

describe('abonnement', () => {
  it('envoie la notification d’essai à l’appareil de la session seulement', async () => {
    push.install();
    const phone = await bootstrapAdmin('alice');
    const laptop = new Client('203.0.113.11');
    await laptop.post('/api/auth/login', { username: 'alice', password: PASSWORD });
    expect((await phone.post('/api/push/test')).body.error.code).toBe('push_not_subscribed');
    await subscribe(phone, 'phone');
    await subscribe(laptop, 'laptop');
    expect((await phone.post('/api/push/test')).status).toBe(200);
    expect(push.deliveries.map((d) => d.to)).toEqual(['phone']);

    const { headers, message } = push.deliveries[0]!;
    expect(message.title).toBe('Notifications activées');
    expect(headers.get('Content-Encoding')).toBe('aes128gcm');
    const { publicKey } = (await phone.get('/api/push')).body;
    const [, jwt, k] = /^vapid t=(.+), k=(.+)$/.exec(headers.get('Authorization')!)!;
    expect(k).toBe(publicKey);
    const [head, claims, signature] = jwt!.split('.') as [string, string, string];
    const decoded = JSON.parse(new TextDecoder().decode(b64UrlToBytes(claims)));
    expect(decoded).toMatchObject({ aud: 'https://fcm.googleapis.com', sub: 'https://panel.test' });
    const ecdsa = { name: 'ECDSA', namedCurve: 'P-256' };
    const key = await crypto.subtle.importKey('raw', b64UrlToBytes(k!), ecdsa, false, ['verify']);
    expect(
      await crypto.subtle.verify(
        { name: 'ECDSA', hash: 'SHA-256' },
        key,
        b64UrlToBytes(signature),
        utf8(`${head}.${claims}`),
      ),
    ).toBe(true);
  });

  it('chiffre l’adresse, n’en garde qu’une par session et cinq par compte', async () => {
    const c = await bootstrapAdmin('alice');
    await subscribe(c, 'old');
    await subscribe(c, 'new');
    expect(await countDevices()).toBe(1);
    const row = await env.DB.prepare('SELECT data_enc FROM push_subscriptions').first<{
      data_enc: string;
    }>();
    expect(row!.data_enc).not.toContain('fcm');
    for (let i = 0; i < 6; i++) {
      const other = new Client(`203.0.113.${20 + i}`);
      await other.post('/api/auth/login', { username: 'alice', password: PASSWORD });
      expect((await subscribe(other, `d${i}`)).status).toBe(200);
    }
    expect(await countDevices()).toBe(5);
  });

  it('survit à un changement de clé de chiffrement', async () => {
    const c = await bootstrapAdmin('alice');
    await subscribe(c, 'a');
    const { publicKey } = await vapidKeys(env);
    const next = btoa('n'.repeat(32));
    await reencrypt({ ...env, ENCRYPTION_KEY: next, ENCRYPTION_KEY_PREVIOUS: env.ENCRYPTION_KEY });

    const after = { ...env, ENCRYPTION_KEY: next };
    expect((await vapidKeys(after)).publicKey).toBe(publicKey);
    const [device] = await listSubscriptions(after, await userIdOf('alice'));
    expect(device?.subscription).toMatchObject({ endpoint: endpoint('a') });
  });

  it('s’arrête à la désactivation, à la déconnexion et à la fermeture des autres sessions', async () => {
    const c = await bootstrapAdmin('alice');
    await subscribe(c, 'a');
    await c.del('/api/push/subscription');
    expect(await countDevices()).toBe(0);

    const other = new Client('203.0.113.12');
    await other.post('/api/auth/login', { username: 'alice', password: PASSWORD });
    await subscribe(other, 'b');
    await subscribe(c, 'a');
    await c.post('/api/account/sessions/revoke-others');
    expect(await countDevices()).toBe(1);
    await c.post('/api/auth/logout');
    expect(await countDevices()).toBe(0);
  });

  it('oublie un appareil que le service push ne connaît plus', async () => {
    push = pushService({ gone: 410 });
    push.install();
    const c = await bootstrapAdmin();
    await subscribe(c, 'gone');
    expect((await c.post('/api/push/test')).status).toBe(404);
    expect(await countDevices()).toBe(0);
  });

  it('garde l’appareil si le service push est en panne', async () => {
    push = pushService({ down: 503 });
    push.install();
    const c = await bootstrapAdmin();
    await subscribe(c, 'down');
    expect((await c.post('/api/push/test')).body.error.code).toBe('push_unavailable');
    expect(await countDevices()).toBe(1);
  });

  it('les alertes sont actives par défaut et se règlent une à une', async () => {
    const c = await bootstrapAdmin();
    expect((await c.get('/api/push')).body.settings).toEqual({
      grades: true,
      homework: true,
      mails: true,
      reminder: true,
    });
    const res = await c.patch('/api/push/settings', { mails: false });
    expect(res.body.settings).toEqual({
      grades: true,
      homework: true,
      mails: false,
      reminder: true,
    });
    expect((await c.patch('/api/push/settings', {})).status).toBe(400);
  });
});

describe('application Android (Firebase)', () => {
  const FID = 'cXyZ0123456789abcdefgh';
  const app = { fid: FID, keys: { p256dh: RFC.p256dh, auth: RFC.auth } };
  const failure = (errorCode: string, status: number) =>
    json({ error: { code: status, details: [{ '@type': 'x' }, { errorCode }] } }, status);

  /** Faux serveurs de Google : échange du compte de service, puis envois. */
  function install(answer: () => Response = () => json({ name: 'x' })) {
    const sent: { body: any; headers: Headers; raw: string }[] = [];
    const grants: URLSearchParams[] = [];
    const mock = installFetchMock(async (call) => {
      if (call.url.pathname === '/v1/projects/panel-test/messages:send') {
        sent.push({ body: JSON.parse(call.body), headers: call.headers, raw: call.body });
        return answer();
      }
      if (call.url.hostname !== 'oauth2.googleapis.com') return undefined;
      grants.push(new URLSearchParams(call.body));
      return json({ access_token: 'fcm-access', expires_in: 3600 });
    });
    return { sent, grants, restore: mock.restore };
  }

  it('envoie un contenu que seul l’appareil peut lire', async () => {
    const google = install();
    try {
      const c = await bootstrapAdmin();
      expect((await c.get('/api/push')).body.fcm).toBe(true);
      expect((await c.put('/api/push/subscription', app)).status).toBe(200);
      expect((await c.post('/api/push/test')).status).toBe(200);
      const [{ body, headers, raw }] = google.sent as [(typeof google.sent)[0]];
      expect(headers.get('Authorization')).toBe('Bearer fcm-access');
      expect(body.message).toMatchObject({
        fid: FID,
        android: { priority: 'HIGH', ttl: '300s' },
      });
      expect(Object.keys(body.message).sort()).toEqual(['android', 'data', 'fid']);
      expect(raw).not.toContain('Notifications');
      const message = JSON.parse(await decrypt(b64UrlToBytes(body.message.data.payload)));
      expect(message.title).toBe('Notifications activées');

      const [, claims] = google.grants[0]!.get('assertion')!.split('.');
      expect(JSON.parse(new TextDecoder().decode(b64UrlToBytes(claims!)))).toMatchObject({
        iss: 'panel@panel-test.iam.gserviceaccount.com',
        scope: 'https://www.googleapis.com/auth/firebase.messaging',
        aud: 'https://oauth2.googleapis.com/token',
      });
    } finally {
      google.restore();
    }
  });

  it('garde le jeton d’envoi chiffré et le réutilise', async () => {
    const google = install();
    try {
      const c = await bootstrapAdmin();
      await c.put('/api/push/subscription', app);
      await c.post('/api/push/test');
      await c.post('/api/push/test');
      expect(google.sent).toHaveLength(2);
      expect(google.grants).toHaveLength(1);
      const row = await env.DB.prepare(
        "SELECT value FROM app_state WHERE key = 'fcm_token'",
      ).first<{
        value: string;
      }>();
      expect(row!.value).not.toContain('fcm-access');
    } finally {
      google.restore();
    }
  });

  it('oublie un appareil désabonné, mais pas après une erreur de configuration', async () => {
    let answer = () => failure('PERMISSION_DENIED', 403);
    const google = install(() => answer());
    try {
      const c = await bootstrapAdmin();
      await c.put('/api/push/subscription', app);
      expect((await c.post('/api/push/test')).body.error.code).toBe('push_unavailable');
      expect(await countDevices()).toBe(1);
      answer = () => failure('UNREGISTERED', 404);
      expect((await c.post('/api/push/test')).body.error.code).toBe('push_not_subscribed');
      expect(await countDevices()).toBe(0);
    } finally {
      google.restore();
    }
  });

  it('s’arrête à la déconnexion et à la désactivation du compte', async () => {
    const admin = await bootstrapAdmin('alice');
    const bob = await registerUser('bob', '198.51.100.80');
    await bob.put('/api/push/subscription', app);
    expect(await countDevices()).toBe(1);
    await bob.post('/api/auth/logout');
    expect(await countDevices()).toBe(0);

    const again = new Client('198.51.100.80');
    await again.post('/api/auth/login', { username: 'bob', password: PASSWORD });
    await again.put('/api/push/subscription', app);
    expect(await countDevices()).toBe(1);
    const id = await userIdOf('bob');
    expect((await admin.post(`/api/admin/users/${id}/deactivate`)).status).toBe(200);
    expect(await countDevices()).toBe(0);
  });

  it('refuse un identifiant invalide, et tout abonnement sans compte de service', async () => {
    const c = await bootstrapAdmin();
    const res = await c.put('/api/push/subscription', { ...app, fid: '../x' });
    expect(res.status).toBe(400);
    for (const FCM_SERVICE_ACCOUNT of [undefined, '', '{', '{}', 'null']) {
      const status = await getPushStatus(
        { ...env, FCM_SERVICE_ACCOUNT } as typeof env,
        await userIdOf('admin'),
      );
      expect(status.fcm).toBe(false);
    }
  });
});

describe('application iOS (Apple)', () => {
  const DEVICE = 'a1b2c3d4'.repeat(8);
  const app = { deviceToken: DEVICE, keys: { p256dh: RFC.p256dh, auth: RFC.auth } };

  /** Faux serveurs d'Apple. */
  function install(answer: () => Response = () => new Response(null, { status: 200 })) {
    const sent: { url: URL; body: any; headers: Headers; raw: string }[] = [];
    const mock = installFetchMock(async (call) => {
      if (!/^api\.(sandbox\.)?push\.apple\.com$/.test(call.url.hostname)) return undefined;
      sent.push({
        url: call.url,
        body: JSON.parse(call.body),
        headers: call.headers,
        raw: call.body,
      });
      return answer();
    });
    return { sent, restore: mock.restore };
  }

  it('envoie un contenu que seul l’appareil peut lire', async () => {
    const apple = install();
    try {
      const c = await bootstrapAdmin();
      expect((await c.get('/api/push')).body.apns).toBe(true);
      expect((await c.put('/api/push/subscription', app)).status).toBe(200);
      expect((await c.post('/api/push/test')).status).toBe(200);
      const [{ url, body, headers, raw }] = apple.sent as [(typeof apple.sent)[0]];
      expect(url.href).toBe(`https://api.push.apple.com/3/device/${DEVICE}`);
      expect(headers.get('apns-topic')).toBe('app.panel.dashboard');
      expect(headers.get('apns-push-type')).toBe('alert');
      expect(Number(headers.get('apns-expiration'))).toBeGreaterThan(Date.now() / 1000 + 200);
      expect(body.aps).toEqual({
        alert: { title: 'Panel', body: 'Nouvelle notification' },
        sound: 'default',
        'mutable-content': 1,
      });
      expect(Object.keys(body).sort()).toEqual(['aps', 'payload']);
      expect(raw).not.toContain('activées');
      const message = JSON.parse(await decrypt(b64UrlToBytes(body.payload)));
      expect(message.title).toBe('Notifications activées');

      const [head, claims, signature] = headers.get('Authorization')!.slice(7).split('.');
      const read = (part: string) => JSON.parse(new TextDecoder().decode(b64UrlToBytes(part)));
      expect(read(head!)).toEqual({ alg: 'ES256', kid: 'KEY1234567' });
      expect(read(claims!).iss).toBe('TEAM123456');
      expect(b64UrlToBytes(signature!)).toHaveLength(64);
    } finally {
      apple.restore();
    }
  });

  it('sert une construction d’essai par les serveurs de test, et réutilise le jeton chiffré', async () => {
    const apple = install();
    try {
      const c = await bootstrapAdmin();
      await c.put('/api/push/subscription', { ...app, sandbox: true });
      await c.post('/api/push/test');
      await c.post('/api/push/test');
      expect(apple.sent.map((s) => s.url.hostname)).toEqual([
        'api.sandbox.push.apple.com',
        'api.sandbox.push.apple.com',
      ]);
      const [first, second] = apple.sent.map((s) => s.headers.get('Authorization')!);
      expect(second).toBe(first);
      const row = await env.DB.prepare(
        "SELECT value FROM app_state WHERE key = 'apns_token'",
      ).first<{ value: string }>();
      expect(row!.value).not.toContain(first!.slice(7));
    } finally {
      apple.restore();
    }
  });

  it('oublie un appareil désabonné, mais pas après une erreur de configuration', async () => {
    let answer = () => json({ reason: 'InvalidProviderToken' }, 403);
    const apple = install(() => answer());
    try {
      const c = await bootstrapAdmin();
      for (const [reason, status] of [
        ['Unregistered', 410],
        ['BadDeviceToken', 400],
      ] as const) {
        await c.put('/api/push/subscription', app);
        answer = () => json({ reason: 'InvalidProviderToken' }, 403);
        expect((await c.post('/api/push/test')).body.error.code).toBe('push_unavailable');
        expect(await countDevices()).toBe(1);
        answer = () => json({ reason }, status);
        expect((await c.post('/api/push/test')).body.error.code).toBe('push_not_subscribed');
        expect(await countDevices()).toBe(0);
      }
    } finally {
      apple.restore();
    }
  });

  it('refuse un identifiant invalide, et tout abonnement sans clé d’envoi', async () => {
    const c = await bootstrapAdmin();
    for (const deviceToken of ['../x', DEVICE.toUpperCase(), 'ab']) {
      expect((await c.put('/api/push/subscription', { ...app, deviceToken })).status).toBe(400);
    }
    for (const APNS_KEY of [undefined, '', '{', '{}', 'null']) {
      const status = await getPushStatus(
        { ...env, APNS_KEY } as typeof env,
        await userIdOf('admin'),
      );
      expect(status.apns).toBe(false);
    }
  });
});

describe('nouvelles notes', () => {
  const grade = (id: number, libelleMatiere: string, date = today()) => ({
    id,
    libelleMatiere,
    devoir: `Contrôle ${id}`,
    date,
    valeur: '15',
    noteSur: '20',
  });

  async function setup() {
    const ed = newEdState();
    const notes = [grade(1, 'MATHS')];
    push.install((call) => {
      if (!/\/notes\.awp$/i.test(call.url.pathname)) return undefined;
      return new Response(JSON.stringify({ code: 200, data: { notes } }), {
        headers: { 'x-token': 'token-renewed' },
      });
    }, edHandler(ed));
    const c = await bootstrapAdmin('alice');
    await c.post('/api/ecoledirecte/link', { identifiant: ed.identifiant, password: ed.password });
    await subscribe(c, 'phone');
    return { c, ed, notes };
  }

  it('annonce les notes apparues depuis la synchro précédente, une seule fois et sans la valeur', async () => {
    const { notes } = await setup();
    await runScheduled(controller(CRON_ED), env);
    expect(push.deliveries).toHaveLength(0); // première synchro : point de départ
    notes.push(grade(2, 'ANGLAIS'));
    await runScheduled(controller(CRON_ED), env);
    await runScheduled(controller(CRON_ED), env);
    expect(push.deliveries.map((d) => d.message)).toEqual([
      { title: 'Nouvelle note', body: 'ANGLAIS : Contrôle 2', url: '/app/-/grades' },
    ]);
    const logs = await env.DB.prepare("SELECT detail FROM logs WHERE event = 'push_sent'").all();
    expect(JSON.stringify(logs.results)).not.toContain('ANGLAIS');
  });

  it('annonce une note même au-delà de 80, et ignore une note ancienne', async () => {
    const { notes } = await setup();
    const old = new Date(Date.now() - 90 * 86400_000).toISOString().slice(0, 10);
    notes.length = 0;
    for (let i = 1; i <= 85; i++) notes.push(grade(i, 'MATHS', old));
    await runScheduled(controller(CRON_ED), env);
    notes.push(grade(500, 'SVT'), grade(501, 'LATIN', old));
    await runScheduled(controller(CRON_ED), env);
    expect(push.deliveries.map((d) => d.message.body)).toEqual(['SVT : Contrôle 500']);
  });

  it('n’envoie rien si l’alerte est désactivée', async () => {
    const { c, notes } = await setup();
    await c.patch('/api/push/settings', { grades: false });
    await runScheduled(controller(CRON_ED), env);
    notes.push(grade(2, 'ANGLAIS'));
    await runScheduled(controller(CRON_ED), env);
    expect(push.deliveries).toHaveLength(0);
  });
});

describe('nouveaux devoirs', () => {
  const homework = (idDevoir: number, matiere: string, over = {}) => ({
    matiere,
    idDevoir,
    effectue: false,
    ...over,
  });

  async function setup() {
    const ed = newEdState({ homework: { '2099-12-01': [homework(1, 'MATHS')] } });
    push.install(edHandler(ed));
    const c = await bootstrapAdmin('alice');
    await c.post('/api/ecoledirecte/link', { identifiant: ed.identifiant, password: ed.password });
    await subscribe(c, 'phone');
    return { c, ed };
  }
  const sync = () => runScheduled(controller(CRON_ED), env);

  it('annonce les devoirs ajoutés depuis la synchro précédente, une seule fois', async () => {
    const { ed } = await setup();
    await sync();
    expect(push.deliveries).toHaveLength(0); // première synchro : point de départ
    ed.homework['2099-12-01']!.push(homework(2, 'ANGLAIS'));
    await sync();
    await sync();
    expect(push.deliveries.map((d) => d.message)).toEqual([
      {
        title: 'Nouveau devoir',
        body: 'ANGLAIS : pour le mardi 1 décembre',
        url: '/app/-/homeworks',
      },
    ]);
    const logs = await env.DB.prepare("SELECT detail FROM logs WHERE event = 'push_sent'").all();
    expect(JSON.stringify(logs.results)).not.toContain('ANGLAIS');
  });

  it('n’annonce ni un devoir déplacé, ni un devoir retiré puis remis', async () => {
    const { ed } = await setup();
    await sync();
    const [maths] = ed.homework['2099-12-01']!;
    ed.homework = { '2099-12-08': [maths!] };
    await sync();
    ed.homework = {};
    await sync();
    ed.homework = { '2099-12-08': [maths!] };
    await sync();
    expect(push.deliveries).toHaveLength(0);
  });

  it('ignore un devoir passé ou déjà coché', async () => {
    const { ed } = await setup();
    await sync();
    ed.homework['2020-01-06'] = [homework(2, 'LATIN')];
    ed.homework['2099-12-02'] = [homework(3, 'SVT', { effectue: true })];
    await sync();
    expect(push.deliveries).toHaveLength(0);
  });

  it('n’annonce rien à la première synchro après la mise à jour ou un changement d’élève', async () => {
    const { ed } = await setup();
    await sync();
    const setMeta = (meta: object) =>
      env.DB.prepare("UPDATE sync_state SET meta = ? WHERE kind = 'ecoledirecte'")
        .bind(JSON.stringify(meta))
        .run();
    const row = await env.DB.prepare(
      "SELECT meta FROM sync_state WHERE kind = 'ecoledirecte'",
    ).first<{ meta: string }>();
    const { studentId } = JSON.parse(row!.meta) as { studentId: number };
    ed.homework['2099-12-01']!.push(homework(2, 'ANGLAIS'));
    await setMeta({ studentId });
    await sync();
    await setMeta({ studentId: studentId + 1, homework: {} });
    await sync();
    expect(push.deliveries).toHaveLength(0);
  });

  it('n’envoie rien si l’alerte est désactivée', async () => {
    const { c, ed } = await setup();
    await c.patch('/api/push/settings', { homework: false });
    await sync();
    ed.homework['2099-12-01']!.push(homework(2, 'ANGLAIS'));
    await sync();
    expect(push.deliveries).toHaveLength(0);
  });
});

describe('nouveaux mails', () => {
  it('annonce les mails non lus arrivés après l’abonnement, même déjà en cache', async () => {
    const google = newGoogleState({ grantedScope: `openid email profile ${SCOPE.gmailReadonly}` });
    const mail = (id: string, date: number, unread = true) => ({
      id,
      from: 'Mme Leroy <leroy@example.com>',
      subject: `Objet ${id}`,
      date,
      unread,
      body: 'secret',
    });
    const gmail = newGmailState([mail('mail0001', Date.now() - 3600_000)]);
    push.install(googleOAuthHandler(google), gmailHandler(gmail));
    const c = await bootstrapAdmin('alice');
    await connectGoogle(c, 'gmail');
    await subscribe(c, 'phone');
    await runScheduled(controller(CRON_GMAIL), env);
    expect(push.deliveries).toHaveLength(0);

    // Mails mis en cache par l'application ouverte, avant le passage du cron.
    const uid = await userIdOf('alice');
    const later = Math.floor(Date.now() / 1000) + 5;
    const insert = (id: string, unread: number, labels: string[]) =>
      env.DB.prepare(
        `INSERT INTO gmail_messages (user_id, id, thread_id, from_name, subject, date_ts, unread, label_ids)
         VALUES (?, ?, ?, 'Mme Leroy', 'Sortie scolaire', ?, ?, ?)`,
      )
        .bind(uid, id, id, later, unread, JSON.stringify(labels))
        .run();
    await insert('new', 1, ['INBOX', 'UNREAD']);
    await insert('read', 0, ['INBOX']);
    await insert('promo', 1, ['INBOX', 'UNREAD', 'CATEGORY_PROMOTIONS']);
    const { notifyNewMails } = await import('../src/services/push');
    await notifyNewMails(env, uid);
    await notifyNewMails(env, uid);
    expect(push.deliveries.map((d) => d.message)).toEqual([
      { title: 'Mme Leroy', body: 'Sortie scolaire', url: '/app/-/gmail' },
    ]);
  });
});

describe('rappel du soir', () => {
  const evening = new Date('2026-11-30T17:05:00Z'); // 18 h 05 à Paris

  async function setup() {
    const ed = newEdState({
      homework: {
        '2026-12-01': [
          { matiere: 'MATHS', idDevoir: 1, effectue: false },
          { matiere: 'ANGLAIS', idDevoir: 2, effectue: true },
          { matiere: 'SVT', idDevoir: 3, effectue: false, interrogation: true } as never,
        ],
        '2026-12-02': [{ matiere: 'LATIN', idDevoir: 4, effectue: false }],
      },
    });
    push.install(edHandler(ed));
    const c = await bootstrapAdmin('alice');
    await c.post('/api/ecoledirecte/link', { identifiant: ed.identifiant, password: ed.password });
    for (const [title, dueAt] of [
      ['Exposé', '2026-12-01T22:59:00Z'],
      ['Plus tard', '2026-12-02T10:00:00Z'],
    ]) {
      await c.post('/api/tasks', { title, dueAt });
    }
    await subscribe(c, 'phone');
    return { c, ed };
  }
  const at = (date: Date) => vi.useFakeTimers({ now: date, toFake: ['Date'] });

  it('part une fois, le soir, avec les contrôles, devoirs et tâches du lendemain', async () => {
    await setup();
    at(new Date('2026-11-30T16:50:00Z'));
    await runScheduled(controller(CRON_AI), env);
    expect(push.deliveries).toHaveLength(0);
    at(evening);
    await runScheduled(controller(CRON_AI), env);
    await runScheduled(controller(CRON_AI), env);
    expect(push.deliveries.map((d) => d.message)).toEqual([
      {
        title: 'Pour demain',
        body: 'Contrôle : SVT\nDevoirs : MATHS\nTâche : Exposé',
        url: '/app/-/homeworks',
        tag: 'reminder',
      },
    ]);
  });

  it('se limite aux tâches si la session École Directe a expiré', async () => {
    const { c, ed } = await setup();
    ed.tokenValid = false;
    at(evening);
    await runScheduled(controller(CRON_AI), env);
    expect(push.deliveries.map((d) => d.message.body)).toEqual(['Tâche : Exposé']);
    vi.useRealTimers();
    expect((await c.get('/api/ecoledirecte/status')).body.needsReauth).toBe(true);
  });

  it('respecte la limite par passage et ignore les comptes sans appareil', async () => {
    push.install();
    await bootstrapAdmin('sans-appareil');
    for (const [i, name] of ['bob', 'carl'].entries()) {
      const c = await registerUser(name, `198.51.100.${70 + i}`);
      await c.post('/api/tasks', { title: name, dueAt: '2026-12-01T10:00:00Z' });
      await subscribe(c, name);
    }
    at(evening);
    const batchEnv = { ...env, SYNC_BATCH_SIZE: '1' } as typeof env;
    await runScheduled(controller(CRON_AI), batchEnv);
    expect(push.deliveries).toHaveLength(1);
    await runScheduled(controller(CRON_AI), batchEnv);
    expect(push.deliveries.map((d) => d.to).sort()).toEqual(['bob', 'carl']);
  });
});

describe('textes', () => {
  it('regroupe plusieurs nouveautés', () => {
    expect(
      gradesMessage([
        { subject: 'SVT', title: 'a' },
        { subject: 'SVT', title: 'b' },
        { subject: 'EPS', title: 'c' },
      ]),
    ).toMatchObject({ title: '3 nouvelles notes', body: 'SVT, EPS' });
    expect(gradesMessage([{ subject: 'SVT', title: '' }]).body).toBe('SVT');
    const homework = (subject: string, test = false) => ({ subject, test, dueDate: '2026-12-01' });
    expect(
      homeworkMessage([homework('SVT'), homework('SVT', true), homework('EPS')]),
    ).toMatchObject({ title: '3 nouveaux devoirs', body: 'SVT, EPS' });
    expect(homeworkMessage([homework('SVT', true)]).title).toBe('Nouveau contrôle');
    expect(
      mailsMessage([
        { from: 'A', subject: 'x' },
        { from: 'B', subject: 'y' },
      ]),
    ).toMatchObject({ title: '2 nouveaux mails', body: 'A, B' });
    expect(mailsMessage([{ from: 'A', subject: '' }]).body).toBe('(sans objet)');
  });

  it('n’envoie pas de rappel vide', () => {
    expect(reminderMessage([], [])).toBeNull();
    const done = { id: '1', subject: 'EPS', dueDate: '', done: true, test: false, content: '' };
    expect(reminderMessage([done], [])).toBeNull();
    // Un contrôle est rappelé même si les révisions sont cochées.
    expect(reminderMessage([{ ...done, test: true }], [])?.body).toBe('Contrôle : EPS');
  });
});
