import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { bootstrapAdmin, resetDb } from './helpers';

beforeEach(() => resetDb());

/** Rejoue les requêtes d'une migration déjà appliquée par `setup.ts` sur des données préparées. */
async function replay(name: string) {
  const migration = env.TEST_MIGRATIONS.find((m) => m.name === name);
  expect(migration, name).toBeDefined();
  for (const q of migration!.queries) await env.DB.prepare(q).run();
}

async function insertTask(userId: string, id: string, source: string, extra = '') {
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO tasks (id, user_id, title, priority, status, source, source_ref, calendar_event_id,
                        created_at, updated_at)
     VALUES (?, ?, ?, 'normal', 'todo', ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      userId,
      id,
      source,
      source === 'manual' ? null : `4242:${id}`,
      extra || null,
      now,
      now,
    )
    .run();
}

describe('0004_drop_imported_homework', () => {
  it('supprime les devoirs importés (planifiés ou non) et garde les tâches manuelles et Gmail', async () => {
    await bootstrapAdmin('admin');
    const { id: userId } = (await env.DB.prepare('SELECT id FROM users').first<{ id: string }>())!;
    await insertTask(userId, 'hw-1', 'ecoledirecte');
    await insertTask(userId, 'hw-2', 'ecoledirecte', 'ev-123');
    await insertTask(userId, 'perso', 'manual');
    await insertTask(userId, 'mail', 'gmail');

    await replay('0004_drop_imported_homework.sql');

    const rows = await env.DB.prepare('SELECT id FROM tasks ORDER BY id').all<{ id: string }>();
    expect(rows.results.map((r) => r.id)).toEqual(['mail', 'perso']);
  });
});
