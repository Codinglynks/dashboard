import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { runScheduled } from '../src/cron';
import { CRON_CLEANUP } from '../src/services/cron-sync';
import { bootstrapAdmin, Client, registerUser, resetDb, secureAdmin, signIn } from './helpers';

beforeEach(() => resetDb());

const inDays = (days: number) => new Date(Date.now() + days * 86400_000).toISOString();

async function create(admin: Client, body: Record<string, unknown>) {
  const res = await admin.post('/api/admin/announcements', { message: 'Message', ...body });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.id as string;
}

describe('annonces : droits', () => {
  it('refuse les routes admin aux utilisateurs et aux anonymes', async () => {
    const admin = await bootstrapAdmin('admin');
    const id = await create(admin, { title: 'A' });
    const user = await registerUser('bob', '198.51.100.130');
    const anon = new Client('198.51.100.131');
    expect((await user.get('/api/admin/announcements')).status).toBe(403);
    expect((await anon.get('/api/admin/announcements')).status).toBe(401);
    expect((await user.post('/api/admin/announcements', { title: 'x', message: 'y' })).status).toBe(
      403,
    );
    expect((await user.patch(`/api/admin/announcements/${id}`, { active: false })).status).toBe(
      403,
    );
    expect((await user.del(`/api/admin/announcements/${id}`)).status).toBe(403);
    expect((await anon.get('/api/announcements')).status).toBe(401);
  });

  it('exige le jeton CSRF sur les mutations admin et utilisateur', async () => {
    const admin = await bootstrapAdmin('admin');
    const id = await create(admin, { title: 'A' });
    const user = await registerUser('bob', '198.51.100.132');
    const noCsrf = { csrf: false } as const;
    for (const [client, method, path] of [
      [admin, 'POST', '/api/admin/announcements'],
      [admin, 'PATCH', `/api/admin/announcements/${id}`],
      [admin, 'DELETE', `/api/admin/announcements/${id}`],
      [user, 'POST', `/api/announcements/${id}/read`],
    ] as const) {
      const res = await client.req(method, path, { title: 'x', message: 'y' }, noCsrf);
      expect(res.status, `${method} ${path}`).toBe(403);
      expect(res.body.error.code).toBe('csrf');
    }
    expect((await admin.get('/api/admin/announcements')).body.announcements).toHaveLength(1);
  });
});

describe('annonces : validation', () => {
  it('refuse un niveau inconnu, un texte trop long et une expiration passée', async () => {
    const admin = await bootstrapAdmin('admin');
    const bad = [
      { title: 'A', message: 'B', level: 'critique' },
      { title: '', message: 'B' },
      { title: 'A', message: 'x'.repeat(2001) },
      { title: 'A'.repeat(121), message: 'B' },
      { title: 'A', message: 'B', expiresAt: 'demain' },
    ];
    for (const body of bad) {
      const res = await admin.post('/api/admin/announcements', body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body.error.code).toBe('validation_error');
    }
    const past = await admin.post('/api/admin/announcements', {
      title: 'A',
      message: 'B',
      expiresAt: inDays(-1),
    });
    expect(past.status).toBe(400);
    expect(past.body.error.code).toBe('expires_in_past');
    expect((await admin.get('/api/admin/announcements?level=critique')).body.error.code).toBe(
      'validation_error',
    );
  });

  it('la contrainte SQL refuse un niveau inconnu', async () => {
    const now = new Date().toISOString();
    await expect(
      env.DB.prepare(
        "INSERT INTO announcements (id, title, message, level, created_at, updated_at) VALUES ('x', 't', 'm', 'critique', ?, ?)",
      )
        .bind(now, now)
        .run(),
    ).rejects.toThrow();
    await env.DB.prepare(
      "INSERT INTO announcements (id, title, message, created_at, updated_at) VALUES ('y', 't', 'm', ?, ?)",
    )
      .bind(now, now)
      .run();
    const row = await env.DB.prepare(
      "SELECT level, active FROM announcements WHERE id = 'y'",
    ).first();
    expect(row).toEqual({ level: 'info', active: 1 });
  });

  it('garde le message en texte brut', async () => {
    const admin = await bootstrapAdmin('admin');
    await create(admin, { title: 'HTML', message: '<b>gras</b>\nligne 2' });
    const user = await registerUser('bob', '198.51.100.133');
    const [a] = (await user.get('/api/announcements')).body.unread;
    expect(a.message).toBe('<b>gras</b>\nligne 2');
    expect(a.level).toBe('info');
  });
});

describe('annonces : côté utilisateur', () => {
  it('trie par niveau puis date, et liste les urgentes pour le bandeau', async () => {
    const admin = await bootstrapAdmin('admin');
    const info1 = await create(admin, { title: 'info 1' });
    const urgent1 = await create(admin, { title: 'urgent 1', level: 'urgent' });
    const important = await create(admin, { title: 'important', level: 'important' });
    const info2 = await create(admin, { title: 'info 2', level: 'info' });
    const urgent2 = await create(admin, { title: 'urgent 2', level: 'urgent' });
    // Dates de création distinctes et croissantes.
    for (const [i, id] of [info1, urgent1, important, info2, urgent2].entries()) {
      await env.DB.prepare('UPDATE announcements SET created_at = ? WHERE id = ?')
        .bind(new Date(Date.UTC(2026, 0, 1 + i)).toISOString(), id)
        .run();
    }
    const user = await registerUser('bob', '198.51.100.134');
    const res = await user.get('/api/announcements');
    expect(res.status).toBe(200);
    expect(res.body.unread.map((a: any) => a.id)).toEqual([
      urgent2,
      urgent1,
      important,
      info2,
      info1,
    ]);
    expect(res.body.urgent.map((a: any) => a.id)).toEqual([urgent2, urgent1]);
  });

  it('masque les annonces désactivées et expirées', async () => {
    const admin = await bootstrapAdmin('admin');
    const off = await create(admin, { title: 'désactivée', active: false });
    const expiring = await create(admin, {
      title: 'expire',
      level: 'urgent',
      expiresAt: inDays(1),
    });
    const visible = await create(admin, { title: 'visible', expiresAt: inDays(2) });
    await env.DB.prepare('UPDATE announcements SET expires_at = ? WHERE id = ?')
      .bind(inDays(-1), expiring)
      .run();
    const user = await registerUser('bob', '198.51.100.135');
    const body = (await user.get('/api/announcements')).body;
    expect(body.unread.map((a: any) => a.id)).toEqual([visible]);
    expect(body.urgent).toEqual([]);
    expect((await user.post(`/api/announcements/${off}/read`)).status).toBe(404);
    expect((await user.post(`/api/announcements/${expiring}/read`)).status).toBe(404);

    const list = (await admin.get('/api/admin/announcements')).body.announcements;
    const status = Object.fromEntries(list.map((a: any) => [a.id, a.status]));
    expect(status).toEqual({ [visible]: 'active', [expiring]: 'expired', [off]: 'inactive' });
    expect(
      (await admin.get('/api/admin/announcements?status=expired')).body.announcements.map(
        (a: any) => a.id,
      ),
    ).toEqual([expiring]);
  });

  it('marque comme lue : plus proposée, mais toujours dans le bandeau si urgente', async () => {
    const admin = await bootstrapAdmin('admin');
    const urgent = await create(admin, { title: 'urgent', level: 'urgent' });
    const info = await create(admin, { title: 'info' });
    const bob = await registerUser('bob', '198.51.100.136');
    const zoe = await registerUser('zoe', '198.51.100.137');
    expect((await bob.post(`/api/announcements/${urgent}/read`)).status).toBe(200);
    expect((await bob.post(`/api/announcements/${urgent}/read`)).status).toBe(200); // idempotent
    expect((await bob.post(`/api/announcements/${info}/read`)).status).toBe(200);
    const body = (await bob.get('/api/announcements')).body;
    expect(body.unread).toEqual([]);
    expect(body.urgent.map((a: any) => a.id)).toEqual([urgent]);
    // Les lectures sont propres à chaque compte.
    expect((await zoe.get('/api/announcements')).body.unread).toHaveLength(2);
    expect((await bob.post('/api/announcements/inconnue/read')).status).toBe(404);

    const list = (await admin.get('/api/admin/announcements')).body;
    expect(list.userCount).toBe(3);
    expect(Object.fromEntries(list.announcements.map((a: any) => [a.id, a.readCount]))).toEqual({
      [urgent]: 1,
      [info]: 1,
    });
  });
});

describe('annonces : administration', () => {
  it('crée, filtre par niveau, modifie, désactive et supprime (avec audit)', async () => {
    const admin = await bootstrapAdmin('admin');
    const id = await create(admin, { title: 'Maintenance', level: 'important' });
    await create(admin, { title: 'Autre' });

    const filtered = (await admin.get('/api/admin/announcements?level=important')).body;
    expect(filtered.announcements.map((a: any) => a.id)).toEqual([id]);
    expect(filtered.announcements[0]).toMatchObject({
      title: 'Maintenance',
      level: 'important',
      active: true,
      status: 'active',
      createdByName: 'Admin',
      readCount: 0,
      expiresAt: null,
    });

    const expiresAt = inDays(3);
    expect(
      (
        await admin.patch(`/api/admin/announcements/${id}`, {
          level: 'urgent',
          title: 'Maintenance ce soir',
          expiresAt,
        })
      ).status,
    ).toBe(200);
    expect((await admin.patch(`/api/admin/announcements/${id}`, {})).status).toBe(400);
    expect((await admin.patch(`/api/admin/announcements/${id}`, { level: 'x' })).status).toBe(400);
    expect((await admin.patch(`/api/admin/announcements/${id}`, { active: false })).status).toBe(
      200,
    );
    const [updated] = (await admin.get('/api/admin/announcements?level=urgent')).body.announcements;
    expect(updated).toMatchObject({
      title: 'Maintenance ce soir',
      level: 'urgent',
      active: false,
      status: 'inactive',
      expiresAt: new Date(expiresAt).toISOString(),
    });

    const bob = await registerUser('bob', '198.51.100.138');
    expect((await admin.patch(`/api/admin/announcements/${id}`, { active: true })).status).toBe(
      200,
    );
    await bob.post(`/api/announcements/${id}/read`);
    expect((await admin.del(`/api/admin/announcements/${id}`)).status).toBe(200);
    expect((await admin.del(`/api/admin/announcements/${id}`)).status).toBe(404);
    expect(
      await env.DB.prepare('SELECT 1 FROM announcement_reads WHERE announcement_id = ?')
        .bind(id)
        .first(),
    ).toBeNull();

    const audit = (await admin.get('/api/admin/audit')).body.entries
      .filter((e: any) => e.action.startsWith('announcement_'))
      .reverse()
      .map((e: any) => [e.action, e.detail.level]);
    expect(audit).toEqual([
      ['announcement_created', 'important'],
      ['announcement_created', 'info'],
      ['announcement_updated', 'urgent'],
      ['announcement_deactivated', 'urgent'],
      ['announcement_activated', 'urgent'],
      ['announcement_deleted', 'urgent'],
    ]);
  });

  it('le cron de purge supprime les annonces expirées depuis plus de 30 jours et leurs lectures', async () => {
    const admin = await bootstrapAdmin('admin');
    const old = await create(admin, { title: 'ancienne', expiresAt: inDays(1) });
    const recent = await create(admin, { title: 'récente', expiresAt: inDays(1) });
    const forever = await create(admin, { title: 'sans fin' });
    const bob = await registerUser('bob', '198.51.100.139');
    await bob.post(`/api/announcements/${old}/read`);
    await env.DB.batch([
      env.DB.prepare('UPDATE announcements SET expires_at = ? WHERE id = ?').bind(inDays(-31), old),
      env.DB.prepare('UPDATE announcements SET expires_at = ? WHERE id = ?').bind(
        inDays(-5),
        recent,
      ),
    ]);
    await runScheduled({ cron: CRON_CLEANUP } as unknown as ScheduledController, env);
    const ids = (await env.DB.prepare('SELECT id FROM announcements').all<{ id: string }>()).results
      .map((r) => r.id)
      .sort();
    expect(ids).toEqual([recent, forever].sort());
    expect(
      await env.DB.prepare('SELECT 1 FROM announcement_reads WHERE announcement_id = ?')
        .bind(old)
        .first(),
    ).toBeNull();
  });

  it('supprime les lectures d’un compte supprimé et garde l’annonce de son auteur', async () => {
    const admin = await bootstrapAdmin('admin');
    const other = await registerUser('chef', '198.51.100.140');
    const users = (await admin.get('/api/admin/users')).body.users;
    const chefId = users.find((u: any) => u.displayName === 'chef').id;
    await admin.patch(`/api/admin/users/${chefId}/role`, { role: 'admin' });
    await signIn(other, 'chef');
    await secureAdmin('chef');
    const id = await create(other, { title: 'de chef' });
    await other.post(`/api/announcements/${id}/read`);
    expect((await admin.del(`/api/admin/users/${chefId}`)).status).toBe(200);
    const [a] = (await admin.get('/api/admin/announcements')).body.announcements;
    expect(a).toMatchObject({ id, createdByName: null, readCount: 0 });
  });
});
