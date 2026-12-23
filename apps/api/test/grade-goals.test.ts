import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { GradeGoal } from '@panel/shared';
import { reencrypt } from '../src/services/reencrypt';
import { bootstrapAdmin, Client, registerUser, resetDb } from './helpers';
import { edHandler, installFetchMock, newEdState, type EdMockState } from './mocks';

/** Objectifs de moyenne de la page Notes (routes/grade-goals.ts). École Directe est simulé (mocks.ts). */

let ed: EdMockState;
let mock: ReturnType<typeof installFetchMock>;

beforeEach(async () => {
  await resetDb();
  ed = newEdState();
  ed.typeCompte = '1';
  ed.students = [
    { id: 11, prenom: 'Camille', nom: 'Dupont' },
    { id: 12, prenom: 'Louis', nom: 'Dupont' },
  ];
  mock = installFetchMock(edHandler(ed));
});
afterEach(() => mock.restore());

async function link(c: Client): Promise<Client> {
  const res = await c.post('/api/ecoledirecte/link', {
    identifiant: ed.identifiant,
    password: ed.password,
  });
  expect(res.status).toBe(200);
  return c;
}
const linked = async () => link(await bootstrapAdmin('admin'));

const maths: GradeGoal = { period: '2026:A001', subject: 'MATHEMATIQUES', target: 15, coef: 1 };
const url = (studentId = 11) => `/api/ecoledirecte/goals/${studentId}`;
const save = async (c: Client, goal: GradeGoal, studentId?: number) =>
  expect((await c.put(url(studentId), goal)).status).toBe(200);
const goals = async (c: Client, studentId?: number): Promise<GradeGoal[]> => {
  const res = await c.get(url(studentId));
  expect(res.status).toBe(200);
  return res.body.goals;
};
const count = async () =>
  (await env.DB.prepare('SELECT COUNT(*) AS n FROM grade_goals').first<{ n: number }>())?.n;

describe('objectifs de moyenne', () => {
  it('enregistre, modifie et supprime un objectif', async () => {
    const c = await linked();
    expect(await goals(c)).toEqual([]);
    await save(c, maths);
    expect(await goals(c)).toEqual([maths]);
    await save(c, { ...maths, target: 16.5, coef: 2 });
    expect(await goals(c)).toEqual([{ ...maths, target: 16.5, coef: 2 }]);
    await save(c, { ...maths, tests: 3 });
    expect(await goals(c)).toEqual([{ ...maths, tests: 3 }]);
    const res = await c.del(`${url()}?period=2026%3AA001&subject=MATHEMATIQUES`);
    expect(res.status).toBe(200);
    expect(await goals(c)).toEqual([]);
  });

  it('garde un objectif par matière et par période', async () => {
    const c = await linked();
    await save(c, maths);
    await save(c, { ...maths, period: '2026:A002', target: 12 });
    await save(c, { ...maths, subject: 'ANGLAIS', target: 17 });
    await c.del(`${url()}?period=2026%3AA001&subject=MATHEMATIQUES`);
    expect((await goals(c)).map((g) => g.target).sort()).toEqual([12, 17]);
  });

  it('sépare les élèves d’un compte parent et les utilisateurs', async () => {
    const c = await linked();
    await save(c, maths);
    await save(c, { ...maths, target: 10 }, 12);
    // Même élève, rattaché par un autre compte École Directe (l'autre parent).
    ed.accountId = 4343;
    const other = await link(await registerUser('bob'));
    expect(await goals(other)).toEqual([]);
    expect(await goals(c)).toEqual([maths]);
    expect(await goals(c, 12)).toEqual([{ ...maths, target: 10 }]);
  });

  it('chiffre l’objectif et suit un changement de clé', async () => {
    const c = await linked();
    await save(c, maths);
    const read = () =>
      env.DB.prepare('SELECT data_enc FROM grade_goals').first<{ data_enc: string }>();
    const before = (await read())!.data_enc;
    expect(before).not.toContain('target');
    const next = btoa('n'.repeat(32));
    const result = await reencrypt({
      ...env,
      ENCRYPTION_KEY: next,
      ENCRYPTION_KEY_PREVIOUS: env.ENCRYPTION_KEY,
    });
    expect(result.unreadable).toBe(0);
    expect((await read())!.data_enc).not.toBe(before);
  });

  it('refuse un élève hors du compte, un objectif invalide et un compte non rattaché', async () => {
    const c = await linked();
    expect((await c.get(url(99))).status).toBe(404);
    expect((await c.put(url(99), maths)).status).toBe(404);
    expect((await c.get('/api/ecoledirecte/goals/abc')).status).toBe(400);
    for (const bad of [
      { target: 0 },
      { target: 21 },
      { coef: 0 },
      { tests: 0 },
      { tests: 2.5 },
      { subject: '' },
    ]) {
      expect((await c.put(url(), { ...maths, ...bad })).status).toBe(400);
    }
    expect((await c.del(url())).status).toBe(400);
    expect((await (await registerUser('bob')).get(url())).status).toBe(404);
    expect((await new Client().get(url())).status).toBe(401);
    expect(await count()).toBe(0);
  });

  it('disparaît avec le compte École Directe rattaché', async () => {
    const c = await linked();
    await save(c, maths);
    const { identities } = (await c.get('/api/account')).body;
    const { id } = identities.find((i: { provider: string }) => i.provider === 'ecoledirecte');
    expect((await c.del(`/api/account/identities/${id}`)).status).toBe(200);
    expect(await count()).toBe(0);
  });
});
