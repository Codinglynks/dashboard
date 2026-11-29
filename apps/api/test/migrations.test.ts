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

describe('0005_onboarding', () => {
  it('les comptes existants avant la migration valent « idle » : l’assistant ne s’ouvre pas', async () => {
    // Ligne écrite comme avant la migration : sans aucune des nouvelles colonnes.
    const now = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO users (id, display_name, role, active, created_at, updated_at) VALUES ('old', 'Ancien', 'user', 1, ?, ?)",
    )
      .bind(now, now)
      .run();
    const row = await env.DB.prepare(
      "SELECT onboarding_status, onboarding_step, onboarding_skipped, home_page FROM users WHERE id = 'old'",
    ).first();
    expect(row).toEqual({
      onboarding_status: 'idle',
      onboarding_step: null,
      onboarding_skipped: '[]',
      home_page: 'dashboard',
    });
  });

  it('refuse un statut inconnu', async () => {
    const now = new Date().toISOString();
    await expect(
      env.DB.prepare(
        "INSERT INTO users (id, display_name, role, active, created_at, updated_at, onboarding_status) VALUES ('x', 'X', 'user', 1, ?, ?, 'bizarre')",
      )
        .bind(now, now)
        .run(),
    ).rejects.toThrow(/CHECK/i);
  });
});
