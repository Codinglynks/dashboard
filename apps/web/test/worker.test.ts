import { describe, expect, it } from 'vitest';
import worker, { isApiPath, type Env } from '../worker/index';

function fakeEnv() {
  const seen: { api: string[]; assets: string[] } = { api: [], assets: [] };
  const env = {
    API: {
      fetch: async (r: Request) => (seen.api.push(new URL(r.url).pathname), new Response('api')),
    },
    ASSETS: {
      fetch: async (r: Request) => (
        seen.assets.push(new URL(r.url).pathname),
        new Response('asset')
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
});
