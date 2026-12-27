// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { api, app, push, native } = vi.hoisted(() => ({
  api: { get: vi.fn(), put: vi.fn(), del: vi.fn(), post: vi.fn() },
  app: { openInBrowser: vi.fn() },
  push: {
    getState: vi.fn(),
    requestNotifications: vi.fn(),
    subscribe: vi.fn(),
    unsubscribe: vi.fn(),
  },
  native: { plugin: true },
}));
vi.mock('../src/api', () => ({
  api,
  ApiError: class ApiError extends Error {
    constructor(
      public status: number,
      public code: string,
      message: string,
    ) {
      super(message);
    }
  },
}));
vi.mock('../src/panel/native/plugins', () => ({
  isNativeApp: () => true,
  hasNativePush: () => native.plugin,
  PanelApp: app,
  PanelPush: push,
}));

import { connectGoogle } from '../src/panel/native/google';
import {
  disablePush,
  enablePush,
  readPushDevice,
  releasePushDevice,
  syncPushDevice,
} from '../src/panel/push/device';

const subscription = { fid: 'installation', keys: { p256dh: 'p', auth: 'a' } };
const state = (patch: object = {}) => ({
  available: true,
  subscribed: false,
  notifications: 'granted',
  ...patch,
});

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  native.plugin = true;
  api.get.mockResolvedValue({ fcm: true });
  push.getState.mockResolvedValue(state());
  push.requestNotifications.mockResolvedValue(state());
  push.subscribe.mockResolvedValue(subscription);
});

describe('notifications de l’application Android', () => {
  it('reconnaît chaque état de l’appareil', async () => {
    expect(await readPushDevice()).toBe('off');
    push.getState.mockResolvedValue(state({ subscribed: true }));
    expect(await readPushDevice()).toBe('on');
    push.getState.mockResolvedValue(state({ subscribed: true, notifications: 'denied' }));
    expect(await readPushDevice()).toBe('blocked');
    push.getState.mockResolvedValue(state({ available: false }));
    expect(await readPushDevice()).toBe('unsupported');
    push.getState.mockResolvedValue(state());
    api.get.mockResolvedValue({ fcm: false });
    expect(await readPushDevice()).toBe('unsupported');
    // Site plus récent que l'application installée.
    native.plugin = false;
    expect(await readPushDevice()).toBe('unsupported');
  });

  it('abonne l’appareil une fois l’autorisation donnée', async () => {
    expect(await enablePush('alice')).toBe('on');
    expect(api.put).toHaveBeenCalledWith('/api/push/subscription', subscription);

    push.requestNotifications.mockResolvedValue(state({ notifications: 'denied' }));
    push.subscribe.mockClear();
    expect(await enablePush('alice')).toBe('blocked');
    expect(push.subscribe).not.toHaveBeenCalled();
  });

  it('ne reste pas abonné si l’API refuse', async () => {
    api.put.mockRejectedValue(new Error('réseau'));
    await expect(enablePush('alice')).rejects.toThrow('services Google Play');
    expect(push.unsubscribe).toHaveBeenCalledOnce();
  });

  it('se réabonne après une reconnexion, jamais pour un autre compte', async () => {
    await syncPushDevice('alice');
    expect(push.subscribe).not.toHaveBeenCalled();

    await enablePush('alice');
    await releasePushDevice();
    expect(push.unsubscribe).toHaveBeenCalledOnce();
    push.subscribe.mockClear();
    await syncPushDevice('alice');
    expect(push.subscribe).toHaveBeenCalledOnce();

    push.subscribe.mockClear();
    push.getState.mockResolvedValue(state({ subscribed: true }));
    await syncPushDevice('bob');
    expect(push.subscribe).not.toHaveBeenCalled();
    expect(push.unsubscribe).toHaveBeenCalledTimes(2);
  });

  it('se désactive', async () => {
    await enablePush('alice');
    expect(await disablePush()).toBe('off');
    expect(api.del).toHaveBeenCalledWith('/api/push/subscription');
    push.subscribe.mockClear();
    await syncPushDevice('alice');
    expect(push.subscribe).not.toHaveBeenCalled();
  });
});

describe('Google dans l’application', () => {
  it('ouvre le site dans le navigateur, avec le jeton dans le fragment', async () => {
    api.post.mockResolvedValue({ token: 'jeton' });
    await connectGoogle('gmail');
    expect(api.post).toHaveBeenCalledWith('/api/auth/web-handoff');
    expect(app.openInBrowser).toHaveBeenCalledWith({
      url: `${location.origin}/from-app#jeton`,
    });
  });
});
