import { createExecutionContext, env } from 'cloudflare:test';
import { app } from '../src/index';
import { beforeEach, describe, expect, it } from 'vitest';
import { PRIVACY_POLICY_VERSION } from '@panel/shared';
import { createInvitation } from '../src/services/invitations';
import {
  Client,
  ORIGIN,
  PASSWORD,
  bootstrapAdmin,
  getBootstrapCode,
  registerUser,
  resetDb,
  userIdOf,
} from './helpers';

describe('politique de confidentialité', () => {
  beforeEach(() => resetDb());

  it('est exigée pour créer le premier administrateur', async () => {
    const c = new Client('198.51.100.80');
    const code = await getBootstrapCode(c);
    const res = await c.post('/api/auth/bootstrap', {
      code,
      username: 'admin',
      password: PASSWORD,
      displayName: 'Admin',
    });
    expect(res.status).toBe(400);
  });

  it('est exigée pour créer un compte par invitation, puis enregistrée', async () => {
    await bootstrapAdmin();
    const inv = await createInvitation(env, { kind: 'invite', createdBy: null });
    const body = { token: inv.token, username: 'alice', password: PASSWORD, displayName: 'Alice' };
    expect((await new Client('198.51.100.81').post('/api/auth/register', body)).status).toBe(400);
    expect(
      (
        await new Client('198.51.100.81').post('/api/auth/register', {
          ...body,
          acceptPrivacy: false,
        })
      ).status,
    ).toBe(400);

    const alice = await registerUser('alice2', '198.51.100.82');
    const session = await alice.get('/api/auth/session');
    expect(session.body.user.privacyAccepted).toBe(true);
    const row = await env.DB.prepare('SELECT privacy_version FROM users WHERE id = ?')
      .bind(await userIdOf('alice2'))
      .first<{ privacy_version: string }>();
    expect(row?.privacy_version).toBe(PRIVACY_POLICY_VERSION);
  });

  it("bloque l'API d'un compte existant jusqu'à l'acceptation", async () => {
    const admin = await bootstrapAdmin();
    await env.DB.prepare(
      'UPDATE users SET privacy_accepted_at = NULL, privacy_version = NULL',
    ).run();

    const session = await admin.get('/api/auth/session');
    expect(session.status).toBe(200);
    expect(session.body.user.privacyAccepted).toBe(false);

    const blocked = await admin.get('/api/tasks');
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('privacy_not_accepted');

    expect((await admin.post('/api/account/privacy/accept')).status).toBe(200);
    expect((await admin.get('/api/auth/session')).body.user.privacyAccepted).toBe(true);
    expect((await admin.get('/api/tasks')).status).toBe(200);
  });

  it("déconnecte un client qui ne sait pas afficher la page d'acceptation", async () => {
    const admin = await bootstrapAdmin();
    await env.DB.prepare("UPDATE users SET privacy_version = '2000-01-01'").run();
    admin.privacyClient = false;

    const session = await admin.get('/api/auth/session');
    expect(session.status).toBe(200);
    expect(session.body.authenticated).toBe(false);
    expect([...admin.cookies.keys()].some((k) => k.endsWith('session'))).toBe(false);

    admin.privacyClient = true;
    expect((await admin.get('/api/auth/session')).body.authenticated).toBe(false);
  });

  it("déconnecte un ancien client qui appelle l'API", async () => {
    const admin = await bootstrapAdmin();
    await env.DB.prepare("UPDATE users SET privacy_version = '2000-01-01'").run();
    admin.privacyClient = false;
    expect((await admin.get('/api/tasks')).status).toBe(401);
    admin.privacyClient = true;
    expect((await admin.get('/api/tasks')).status).toBe(401);
  });

  it('est redemandée quand la version change', async () => {
    const admin = await bootstrapAdmin();
    await env.DB.prepare("UPDATE users SET privacy_version = '2000-01-01'").run();
    expect((await admin.get('/api/tasks')).status).toBe(403);
  });

  it('peut être réaffichée par un administrateur, à un compte ou à tous', async () => {
    const admin = await bootstrapAdmin('admin');
    const bob = await registerUser('bob', '198.51.100.90');
    const bobId = await userIdOf('bob');
    expect((await bob.post('/api/admin/privacy/reset')).status).toBe(403);

    expect((await admin.post(`/api/admin/users/${bobId}/privacy/reset`)).status).toBe(200);
    expect((await bob.get('/api/auth/session')).body.user.privacyAccepted).toBe(false);
    expect((await bob.get('/api/dashboard/today')).body.error.code).toBe('privacy_not_accepted');
    expect((await admin.get('/api/auth/session')).body.user.privacyAccepted).toBe(true);

    expect((await bob.post('/api/account/privacy/accept')).status).toBe(200);
    expect((await admin.post('/api/admin/privacy/reset')).status).toBe(200);
    expect((await bob.get('/api/auth/session')).body.user.privacyAccepted).toBe(false);
    expect((await admin.get('/api/auth/session')).body.user.privacyAccepted).toBe(false);
  });
});

describe('contact de l’administrateur', () => {
  const config = async (email?: string) => {
    const res = await app.fetch(
      new Request(`${ORIGIN}/api/auth/config`),
      { ...env, ADMIN_CONTACT_EMAIL: email } as typeof env,
      createExecutionContext(),
    );
    return (await res.json()) as { contactEmail: string | null };
  };

  it('est exposé dans la configuration publique', async () => {
    expect((await config(' admin@example.org ')).contactEmail).toBe('admin@example.org');
  });

  it('est null si absent ou invalide', async () => {
    expect((await config()).contactEmail).toBeNull();
    expect((await config('pas un email')).contactEmail).toBeNull();
  });
});
