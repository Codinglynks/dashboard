import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_BUILD_HEADER, APP_REFRESH_TOKEN_HEADER } from '@panel/shared';

const { native } = vi.hoisted(() => ({ native: { app: false } }));
vi.mock('../src/panel/native/plugins', () => ({ isNativeApp: () => native.app }));

const reload = vi.fn();
const answer = (token: string) =>
  new Response(null, { headers: { [APP_REFRESH_TOKEN_HEADER]: token } });

beforeEach(() => {
  vi.resetModules();
  reload.mockReset();
  vi.stubGlobal('__BUILD_ID__', 'b1');
  vi.stubGlobal('window', { location: { reload } });
});

describe('rechargement de la page', () => {
  it('le site annonce son build, pas l’application Android', async () => {
    const { appRefreshHeaders } = await import('../src/panel/appRefresh');
    native.app = false;
    expect(appRefreshHeaders()[APP_BUILD_HEADER]).toBe('b1');
    native.app = true;
    expect(appRefreshHeaders()).not.toHaveProperty(APP_BUILD_HEADER);
  });

  it('l’ordre d’un admin recharge aussi l’application Android', async () => {
    const { checkAppRefresh } = await import('../src/panel/appRefresh');
    native.app = true;
    checkAppRefresh(answer('0'));
    expect(reload).not.toHaveBeenCalled();
    checkAppRefresh(answer('1'));
    expect(reload).toHaveBeenCalledOnce();
  });
});
