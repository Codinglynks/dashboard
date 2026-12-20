import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bootstrapAdmin, type Client, resetDb } from './helpers';
import { edHandler, installFetchMock, newEdState, type EdMockState } from './mocks';

/** Cache des réponses École Directe (services/ed-cache.ts). École Directe est simulé (mocks.ts). */

let ed: EdMockState;
let mock: ReturnType<typeof installFetchMock>;
/** Réponse de Cloudflare devant École Directe (522 : serveurs d'École Directe injoignables). */
let failWith: number | null;
let delayMs: number;

beforeEach(async () => {
  await resetDb();
  ed = newEdState();
  failWith = null;
  delayMs = 0;
  const handler = edHandler(ed);
  mock = installFetchMock(async (call) => {
    const isData =
      call.url.origin === 'https://api.ecoledirecte.com' && !/login|gtk/i.test(call.url.pathname);
    if (isData && failWith) return new Response('', { status: failWith });
    if (isData && delayMs) await new Promise((r) => setTimeout(r, delayMs));
    return handler(call);
  });
});
afterEach(() => mock.restore());

async function linked(): Promise<Client> {
  const admin = await bootstrapAdmin('admin');
  const res = await admin.post('/api/ecoledirecte/link', {
    identifiant: ed.identifiant,
    password: ed.password,
  });
  expect(res.status).toBe(200);
  return admin;
}

/** Vieillit les copies en cache (au-delà de la fenêtre où École Directe n'est pas rappelé). */
async function ageCache(ms: number) {
  await env.DB.prepare('UPDATE ed_cache SET fetched_at = fetched_at - ?').bind(ms).run();
}

const homeworkDays = async (admin: Client) => {
  const res = await admin.get('/api/ecoledirecte/homework');
  expect(res.status).toBe(200);
  return Object.keys(res.body.days).sort();
};

describe('cache des réponses École Directe', () => {
  it('ne rappelle pas École Directe pour une lecture récente, et chiffre la copie', async () => {
    const admin = await linked();
    await homeworkDays(admin);
    const calls = ed.dataCalls.length;
    await homeworkDays(admin);
    expect(ed.dataCalls.length).toBe(calls);
    const row = await env.DB.prepare('SELECT data_enc FROM ed_cache').first<{ data_enc: string }>();
    expect(row?.data_enc).not.toContain('MATHEMATIQUES');
  });

  it('rappelle École Directe quand la copie a vieilli', async () => {
    const admin = await linked();
    await homeworkDays(admin);
    ed.homework['2099-12-03'] = [{ matiere: 'ANGLAIS', idDevoir: 333, effectue: false }];
    await ageCache(5 * 60_000);
    expect(await homeworkDays(admin)).toContain('2099-12-03');
  });

  it('sert la copie quand École Directe renvoie 522', async () => {
    const admin = await linked();
    const before = await homeworkDays(admin);
    await ageCache(60 * 60_000);
    failWith = 522;
    expect(await homeworkDays(admin)).toEqual(before);
  });

  it('sans copie, une panne d’École Directe reste une erreur', async () => {
    const admin = await linked();
    failWith = 522;
    const res = await admin.get('/api/ecoledirecte/homework');
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe('ecoledirecte_unavailable');
  });

  it('sert la copie sans attendre un École Directe lent', async () => {
    const admin = await linked();
    const before = await homeworkDays(admin);
    await ageCache(5 * 60_000);
    delayMs = 4_000;
    const started = Date.now();
    expect(await homeworkDays(admin)).toEqual(before);
    expect(Date.now() - started).toBeLessThan(3_500);
  });

  it('une modification vide le cache', async () => {
    const admin = await linked();
    await homeworkDays(admin);
    expect(
      (await admin.put('/api/ecoledirecte/homework/done', { done: [111], notDone: [] })).status,
    ).toBe(200);
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM ed_cache').first<{ n: number }>();
    expect(count?.n).toBe(0);
  });

  it('le détachement d’École Directe vide le cache', async () => {
    const admin = await linked();
    await homeworkDays(admin);
    const account = await admin.get('/api/account');
    const identity = account.body.identities.find(
      (i: { provider: string }) => i.provider === 'ecoledirecte',
    );
    expect((await admin.del(`/api/account/identities/${identity.id}`)).status).toBe(200);
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM ed_cache').first<{ n: number }>();
    expect(count?.n).toBe(0);
  });
});
