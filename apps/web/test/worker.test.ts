import { describe, expect, it } from 'vitest';
import { APP_BUILD_HEADER, APP_NEED_REFRESH_HEADER } from '@panel/shared';
import worker, { isApiPath, resetDeployedBuild, type Env } from '../worker/index';

function fakeEnv() {
  const seen: { api: string[]; assets: string[] } = { api: [], assets: [] };
  const env = {
    API: {
      fetch: async (r: Request) => (seen.api.push(new URL(r.url).pathname), new Response('api')),
    },
    ASSETS: {
      fetch: async (r: Request) => (
        seen.assets.push(new URL(r.url).pathname),
        new URL(r.url).pathname === '/version.json'
          ? Response.json({ build: 'b2' })
          : new Response('asset')
      ),
    },
  } as unknown as Env;
  return { env, seen };
}

describe('Worker web (relais /api/* vers le Worker API par Service Binding)', () => {
  it('détecte les chemins API', () => {
    expect(isApiPath('/api')).toBe(true);
    expect(isApiPath('/api/auth/session')).toBe(true);
    expect(isApiPath('/apiary')).toBe(false);
    expect(isApiPath('/tasks')).toBe(false);
  });

  it("relaie /api/* vers l'API sans modifier la requête et sert le reste en assets", async () => {
    const { env, seen } = fakeEnv();
    const req = new Request('https://panel.example/api/tasks?x=1', { method: 'POST', body: '{}' });
    const res = await worker.fetch(req, env);
    expect(await res.text()).toBe('api');
    expect(seen.api).toEqual(['/api/tasks']);
    const page = await worker.fetch(new Request('https://panel.example/tasks'), env);
    expect(await page.text()).toBe('asset');
    expect(seen.assets).toEqual(['/tasks']);
  });

  it("demande le rechargement aux pages d'un build précédent", async () => {
    resetDeployedBuild();
    const { env } = fakeEnv();
    const call = (build: string) =>
      worker.fetch(
        new Request('https://panel.example/api/tasks', { headers: { [APP_BUILD_HEADER]: build } }),
        env,
      );
    expect((await call('b1')).headers.get(APP_NEED_REFRESH_HEADER)).toBe('1');
    const current = await call('b2');
    expect(current.headers.get(APP_NEED_REFRESH_HEADER)).toBeNull();
    expect(await current.text()).toBe('api');
  });

  it('répond 404 sans cache quand un fichier du build manque (index.html renvoyé à sa place)', async () => {
    const { env } = fakeEnv();
    env.ASSETS.fetch = async () =>
      new Response('<!doctype html>', {
        headers: {
          'Content-Type': 'text/html',
          'Cache-Control': 'public, max-age=31536000, immutable',
        },
      });
    const get = (path: string) => worker.fetch(new Request(`https://panel.example${path}`), env);
    const missing = await get('/assets/index-ancien.js');
    expect(missing.status).toBe(404);
    expect(missing.headers.get('Cache-Control')).toBe('no-store');
    expect((await get('/app/0/dashboard')).status).toBe(200);
  });
});
