import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runScheduled } from '../src/cron';
import { CRON_CLEANUP, CRON_ED, CRON_GMAIL } from '../src/services/cron-sync';
import { bootstrapAdmin, connectGoogle, registerUser, resetDb, userIdOf } from './helpers';
import {
  compose,
  edHandler,
  gmailHandler,
  googleOAuthHandler,
  installFetchMock,
  newEdState,
  newGmailState,
  newGoogleState,
  SCOPE,
} from './mocks';

const controller = (cron: string) => ({ cron }) as unknown as ScheduledController;

let mock: ReturnType<typeof installFetchMock> | undefined;
afterEach(() => mock?.restore());
beforeEach(async () => {
  await resetDb();
});

describe('cron : purge', () => {
  it('supprime logs et audit > 90 jours, sessions et états expirés, mais garde le reste', async () => {
    const c = await bootstrapAdmin('admin');
    const old = new Date(Date.now() - 91 * 86400_000).toISOString();
    const recent = new Date(Date.now() - 10 * 86400_000).toISOString();
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO logs (created_at, level, category, event) VALUES (?, 'info', 'auth', 'old')",
      ).bind(old),
      env.DB.prepare(
        "INSERT INTO logs (created_at, level, category, event) VALUES (?, 'info', 'auth', 'recent')",
      ).bind(recent),
      env.DB.prepare("INSERT INTO audit_log (created_at, action) VALUES (?, 'old')").bind(old),
      env.DB.prepare("INSERT INTO audit_log (created_at, action) VALUES (?, 'recent')").bind(
        recent,
      ),
      env.DB.prepare("INSERT INTO rate_limits (key, window_start_ts, count) VALUES ('k', 1, 5)"),
    ]);
    const uid = await userIdOf('admin');
    await env.DB.prepare(
      "INSERT INTO sessions (id, user_id, csrf_token, method, created_at_ts, expires_at_ts, last_seen_ts) VALUES ('expired', ?, 'c', 'password', 1, 2, 1)",
    )
      .bind(uid)
      .run();

    await runScheduled(controller(CRON_CLEANUP), env);

    const events = (
      await env.DB.prepare('SELECT event FROM logs').all<{ event: string }>()
    ).results.map((r) => r.event);
    expect(events).toContain('recent');
    expect(events).not.toContain('old');
    const audits = (
      await env.DB.prepare('SELECT action FROM audit_log').all<{ action: string }>()
    ).results.map((r) => r.action);
    expect(audits).toEqual(['recent']);
    expect(await env.DB.prepare("SELECT 1 FROM sessions WHERE id = 'expired'").first()).toBeNull();
    expect(await env.DB.prepare("SELECT 1 FROM rate_limits WHERE key = 'k'").first()).toBeNull();
    // La session valide de l'admin est conservée.
    expect((await c.get('/api/account')).status).toBe(200);
  });
});

describe('cron : synchro', () => {
  it('synchronise Gmail pour les utilisateurs ayant activé Gmail, et ignore les autres', async () => {
    const google = newGoogleState({ grantedScope: `openid email profile ${SCOPE.gmailReadonly}` });
    const gmail = newGmailState([
      {
        id: 'mail0001',
        from: 'a@example.com',
        subject: 'Hello',
        date: Date.now(),
        unread: true,
        body: 'x',
      },
    ]);
    mock = installFetchMock(compose(googleOAuthHandler(google), gmailHandler(gmail)));
    const alice = await bootstrapAdmin('alice');
    await registerUser('bob', '198.51.100.240'); // sans Google
    await connectGoogle(alice, 'gmail');

    await runScheduled(controller(CRON_GMAIL), env);

    const aliceId = await userIdOf('alice');
    const rows = await env.DB.prepare('SELECT user_id FROM gmail_messages').all<{
      user_id: string;
    }>();
    expect(rows.results.map((r) => r.user_id)).toEqual([aliceId]);
    const logs = await env.DB.prepare("SELECT * FROM logs WHERE event = 'gmail_sync_ok'").all();
    expect(logs.results).toHaveLength(1);
  });

  it('synchronise École Directe et journalise les erreurs (jeton expiré)', async () => {
    const ed = newEdState();
    mock = installFetchMock(edHandler(ed));
    const c = await bootstrapAdmin('admin');
    await c.post('/api/ecoledirecte/link', { identifiant: ed.identifiant, password: ed.password });

    await runScheduled(controller(CRON_ED), env);
    // Les notes sont enregistrées ; les devoirs ne sont plus copiés en tâches.
    expect(
      (await env.DB.prepare('SELECT COUNT(*) AS n FROM ed_grades').first<{ n: number }>())?.n,
    ).toBe(2);
    expect(
      (
        await env.DB.prepare(
          "SELECT COUNT(*) AS n FROM tasks WHERE source = 'ecoledirecte'",
        ).first<{ n: number }>()
      )?.n,
    ).toBe(0);
    expect(
      await env.DB.prepare("SELECT 1 FROM logs WHERE event = 'ed_sync_ok'").first(),
    ).not.toBeNull();

    ed.tokenValid = false;
    await runScheduled(controller(CRON_ED), env);
    expect(
      await env.DB.prepare("SELECT 1 FROM logs WHERE event = 'ed_token_expired'").first(),
    ).not.toBeNull();
    expect((await c.get('/api/ecoledirecte/status')).body.needsReauth).toBe(true);

    // Un compte en attente de reconnexion ne fait pas de requêtes inutiles.
    mock.calls.length = 0;
    await runScheduled(controller(CRON_ED), env);
    expect(mock.calls).toHaveLength(0);
  });

  it('respecte la taille de lot (rotation équitable)', async () => {
    const ed = newEdState();
    mock = installFetchMock(edHandler(ed));
    await bootstrapAdmin('admin');
    const batchEnv = { ...env, SYNC_BATCH_SIZE: '1' } as typeof env;
    // 2 comptes École Directe rattachés (même faux serveur mais ids différents)
    const users = [] as string[];
    for (const [i, name] of ['user1', 'user2'].entries()) {
      const client = await registerUser(name, `198.51.100.${250 + i}`);
      ed.accountId = 9000 + i;
      await client.post('/api/ecoledirecte/link', {
        identifiant: ed.identifiant,
        password: ed.password,
      });
      users.push(await userIdOf(name));
    }
    await runScheduled(controller(CRON_ED), batchEnv);
    await runScheduled(controller(CRON_ED), batchEnv);
    const synced = await env.DB.prepare(
      "SELECT DISTINCT user_id FROM sync_state WHERE kind = 'ecoledirecte' AND last_status = 'ok'",
    ).all<{ user_id: string }>();
    // Deux exécutions de lot 1 : chaque utilisateur est passé une fois.
    expect(synced.results.map((r) => r.user_id).sort()).toEqual(users.sort());
  });
});
