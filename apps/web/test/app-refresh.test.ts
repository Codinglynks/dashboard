import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_BUILD_HEADER, APP_REFRESH_TOKEN_HEADER } from '@panel/shared';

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
  it('le site annonce son build', async () => {
    const { appRefreshHeaders } = await import('../src/panel/appRefresh');
    expect(appRefreshHeaders()[APP_BUILD_HEADER]).toBe('b1');
  });

  it('l’ordre d’un admin recharge la page', async () => {
    const { checkAppRefresh } = await import('../src/panel/appRefresh');
    checkAppRefresh(answer('0'));
    expect(reload).not.toHaveBeenCalled();
    checkAppRefresh(answer('1'));
    expect(reload).toHaveBeenCalledOnce();
  });
});
