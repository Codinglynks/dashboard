import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Client, registerUser, bootstrapAdmin, resetDb } from './helpers';
import { installFetchMock, json } from './mocks';

const release = (tag: string, published_at: string, over = {}) => ({
  tag_name: tag,
  name: tag,
  body: `Notes ${tag}`,
  draft: false,
  prerelease: false,
  published_at,
  ...over,
});
const commit = (sha: string, message: string, parents = 1) => ({
  sha,
  commit: { message },
  parents: Array.from({ length: parents }, () => ({})),
});
const later = (min: number) => new Date(Date.now() + min * 60_000).toISOString();

let releases: unknown[];
let status: number;
let commitsStatus: number;
let mock: ReturnType<typeof installFetchMock>;
let user: Client;

/** Oblige la prochaine lecture à revérifier GitHub. */
const expireCache = () =>
  env.DB.prepare(
    "UPDATE app_state SET value = json_set(value, '$.checkedAt', 0) WHERE key = 'latest_release'",
  ).run();

beforeEach(async () => {
  await resetDb();
  await bootstrapAdmin('admin');
  user = await registerUser('bob', '198.51.100.140');
  releases = [];
  status = 200;
  commitsStatus = 200;
  mock = installFetchMock(({ url }) => {
    if (url.host !== 'api.github.com') return undefined;
    if (url.pathname.endsWith('/releases')) return json(releases, status);
    if (url.pathname.includes('/compare/')) {
      return json(
        {
          commits: [
            commit('a', 'Ancien\n\ndétail'),
            commit('b', 'Récent'),
            commit('m', 'Merge', 2),
          ],
        },
        commitsStatus,
      );
    }
    if (url.pathname.endsWith('/commits')) return json([commit('b', 'Récent')], commitsStatus);
    return undefined;
  });
});
afterEach(() => mock.restore());

describe('releases', () => {
  it('exige une session', async () => {
    const anon = new Client('198.51.100.141');
    expect((await anon.get('/api/app/release')).status).toBe(401);
    expect((await anon.post('/api/app/release/seen', { tag: 'v1' })).status).toBe(401);
  });

  it('ne renvoie rien sans release publiée', async () => {
    releases = [
      release('v2', later(1), { draft: true, published_at: null }),
      release('v3-beta', later(2), { prerelease: true }),
    ];
    expect((await user.get('/api/app/release')).body).toEqual({ release: null, unread: false });
  });

  it('annonce la dernière release avec ses commits, une seule fois', async () => {
    releases = [release('v1.0.0', later(1)), release('v1.1.0', later(2))];
    const { body } = await user.get('/api/app/release');
    expect(body.unread).toBe(true);
    expect(body.release).toMatchObject({ tag: 'v1.1.0', version: '1.1.0', title: '' });
    expect(body.release.commits).toEqual([
      { sha: 'b', title: 'Récent' },
      { sha: 'a', title: 'Ancien' },
    ]);
    expect(mock.calls.at(-1)!.url.pathname).toBe('/repos/exemple/panel/compare/v1.0.0...v1.1.0');

    await user.post('/api/app/release/seen', { tag: 'v1.1.0' });
    expect((await user.get('/api/app/release')).body.unread).toBe(false);
    // Gardée en base : GitHub n'est pas relu.
    expect(mock.calls).toHaveLength(2);

    releases.push(release('v1.2.0', later(3)));
    await expireCache();
    expect((await user.get('/api/app/release')).body).toMatchObject({
      unread: true,
      release: { tag: 'v1.2.0' },
    });
  });

  it('n’ouvre pas une release plus ancienne que le compte', async () => {
    releases = [release('v1.0.0', later(-60))];
    const { body } = await user.get('/api/app/release');
    expect(body.unread).toBe(false);
    expect(body.release.commits).toEqual([{ sha: 'b', title: 'Récent' }]);
  });

  it('garde la dernière release connue quand GitHub ne répond pas', async () => {
    releases = [release('v1.0.0', later(1))];
    await user.get('/api/app/release');
    status = 401;
    await expireCache();
    const res = await user.get('/api/app/release');
    expect(res.status).toBe(200);
    expect(res.body.release.tag).toBe('v1.0.0');
  });

  it('redemande les commits qui n’ont pas pu être lus', async () => {
    releases = [release('v1.0.0', later(1))];
    commitsStatus = 502;
    expect((await user.get('/api/app/release')).body.release.commits).toEqual([]);
    commitsStatus = 200;
    await expireCache();
    expect((await user.get('/api/app/release')).body.release.commits).toHaveLength(1);
  });
});
