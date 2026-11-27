import { createExecutionContext, env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { app } from '../src/index';

const call = (path: string, e: unknown) =>
  app.fetch(new Request(`https://panel.test${path}`), e as typeof env, createExecutionContext());

describe('configuration manquante', () => {
  it('répond 503 explicite (et non une erreur interne) sans ENCRYPTION_KEY', async () => {
    const bare = { ...env, ENCRYPTION_KEY: undefined };
    const res = await call('/api/auth/bootstrap', bare);
    expect(res.status).toBe(503);
    expect(((await res.json()) as any).error.code).toBe('misconfigured');
  });

  it('/api/health indique l’état de la configuration sans rien divulguer', async () => {
    const bare = await (await call('/api/health', { ...env, ENCRYPTION_KEY: undefined })).json();
    expect(bare).toMatchObject({ ok: true, encryptionKey: false });
    const ok = await (await call('/api/health', env)).json();
    expect(ok).toMatchObject({ ok: true, encryptionKey: true });
    expect(JSON.stringify(ok)).not.toContain(env.ENCRYPTION_KEY);
  });
});
