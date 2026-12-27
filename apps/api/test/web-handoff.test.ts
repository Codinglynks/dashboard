import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { bootstrapAdmin, Client, PASSWORD, registerUser, resetDb, userIdOf } from './helpers';

beforeEach(() => resetDb());

const handoff = async (app: Client) =>
  (await app.post('/api/auth/web-handoff')).body.token as string;
const open = (browser: Client, token: string) =>
  browser.post('/api/auth/web-handoff/open', { token });
const signedInAs = async (c: Client) =>
  (await c.get('/api/auth/session')).body.user?.id as string | undefined;

describe('de l’application au navigateur', () => {
  it('connecte le navigateur au même compte, une seule fois', async () => {
    const app = await bootstrapAdmin('alice');
    const token = await handoff(app);
    const row = await env.DB.prepare('SELECT token_hash FROM web_handoffs').first<{
      token_hash: string;
    }>();
    expect(row!.token_hash).not.toBe(token);

    const browser = new Client('198.51.100.10');
    expect((await open(browser, token)).status).toBe(200);
    expect(await signedInAs(browser)).toBe(await userIdOf('alice'));
    // L'application reste connectée, avec sa propre session.
    expect(await signedInAs(app)).toBe(await userIdOf('alice'));

    const other = new Client('198.51.100.11');
    const again = await open(other, token);
    expect(again.status).toBe(401);
    expect(again.body.error.code).toBe('invalid_handoff');
    expect(await signedInAs(other)).toBeUndefined();
  });

  it('refuse un jeton expiré, inconnu, ou d’une session terminée', async () => {
    const app = await bootstrapAdmin('alice');
    const browser = new Client('198.51.100.10');
    expect((await open(browser, 'inconnu')).status).toBe(401);

    const expired = await handoff(app);
    await env.DB.prepare('UPDATE web_handoffs SET expires_at_ts = 1').run();
    expect((await open(browser, expired)).status).toBe(401);

    const orphan = await handoff(app);
    await app.post('/api/auth/logout');
    expect((await open(browser, orphan)).status).toBe(401);
    expect(await signedInAs(browser)).toBeUndefined();
  });

  it('refuse le jeton d’un compte désactivé', async () => {
    const app = await bootstrapAdmin('alice');
    const token = await handoff(app);
    await env.DB.prepare('UPDATE users SET active = 0').run();
    expect((await open(new Client('198.51.100.10'), token)).status).toBe(401);
  });

  it('ne remplace pas un autre compte déjà connecté dans le navigateur', async () => {
    const app = await bootstrapAdmin('alice');
    const browser = await registerUser('bob', '198.51.100.12');
    const res = await open(browser, await handoff(app));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('other_account');
    expect(await signedInAs(browser)).toBe(await userIdOf('bob'));
  });

  it('ne rajeunit pas une connexion ancienne', async () => {
    const app = await bootstrapAdmin('alice');
    await env.DB.prepare('UPDATE sessions SET created_at_ts = created_at_ts - 7200').run();
    const browser = new Client('198.51.100.10');
    await open(browser, await handoff(app));
    const connect = () => browser.post('/api/google/connect', { feature: 'calendar' });
    expect((await connect()).body.error.code).toBe('password_confirmation_required');

    // Connexion récente dans l'application : le navigateur déjà connecté en profite.
    const fresh = new Client('198.51.100.13');
    await fresh.post('/api/auth/login', { username: 'alice', password: PASSWORD });
    expect((await open(browser, await handoff(fresh))).status).toBe(200);
    expect((await connect()).status).toBe(200);
  });

  it('exige une session et le jeton CSRF', async () => {
    const app = await bootstrapAdmin('alice');
    expect((await new Client().post('/api/auth/web-handoff')).status).toBe(401);
    expect((await app.req('POST', '/api/auth/web-handoff', {}, { csrf: false })).status).toBe(403);
    const token = await handoff(app);
    const anonymous = new Client('198.51.100.10');
    const res = await anonymous.req(
      'POST',
      '/api/auth/web-handoff/open',
      { token },
      { csrf: false },
    );
    expect(res.status).toBe(403);
  });
});
