import { env, SELF } from 'cloudflare:test';
import { vi } from 'vitest';
import { PRIVACY_CLIENT_HEADER } from '@panel/shared';

export const ORIGIN = 'https://panel.test';

const TABLES = [
  'tasks',
  'revision_plans',
  'announcement_reads',
  'announcements',
  'ed_cache',
  'pronote_accounts',
  'evaluations_done',
  'app_state',
  'audit_log',
  'logs',
  'oauth_states',
  'web_handoffs',
  'app_challenges',
  'trusted_device_challenges',
  'trusted_devices',
  'login_challenges',
  'bootstrap_codes',
  'invitations',
  'rate_limits',
  'sessions',
  'identities',
  'users',
];

/** Vide toutes les tables entre deux tests (migrations déjà appliquées par setup.ts). */
export async function resetDb(extraTables: string[] = []): Promise<void> {
  for (const t of [...extraTables, ...TABLES]) {
    try {
      await env.DB.prepare(`DELETE FROM ${t}`).run();
    } catch {
      /* table absente à ce stade des migrations */
    }
  }
}

export interface ApiResult<T = any> {
  status: number;
  body: T;
  headers: Headers;
}

/** Client HTTP minimal avec jar de cookies et gestion du jeton CSRF. */
export class Client {
  cookies = new Map<string, string>();
  csrf: string | null = null;
  ip: string;
  /** Client à jour : sait afficher la page d'acceptation de la politique de confidentialité. */
  privacyClient = true;

  constructor(ip = '203.0.113.10') {
    this.ip = ip;
  }

  private storeCookies(res: Response): void {
    for (const line of res.headers.getSetCookie()) {
      const [pair = '', ...attrs] = line.split(';');
      const eq = pair.indexOf('=');
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      const expired = attrs.some((a) => /max-age=0/i.test(a)) || value === '';
      if (expired) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  cookieHeader(): string {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  async raw(
    method: string,
    path: string,
    init: RequestInit & { headers?: Record<string, string> } = {},
  ) {
    const headers: Record<string, string> = {
      'CF-Connecting-IP': this.ip,
      ...(this.privacyClient ? { [PRIVACY_CLIENT_HEADER]: '1' } : {}),
      ...(init.headers ?? {}),
    };
    const cookie = this.cookieHeader();
    if (cookie) headers.Cookie = cookie;
    const res = await SELF.fetch(`${ORIGIN}${path}`, {
      ...init,
      method,
      headers,
      redirect: 'manual',
    });
    this.storeCookies(res);
    return res;
  }

  async refreshCsrf(): Promise<string> {
    const r = await this.raw('GET', '/api/auth/session');
    const body = (await r.json()) as { csrfToken: string };
    this.csrf = body.csrfToken;
    return this.csrf;
  }

  async req<T = any>(
    method: string,
    path: string,
    body?: unknown,
    opts: { csrf?: boolean | string; origin?: string | null } = {},
  ): Promise<ApiResult<T>> {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (method !== 'GET') {
      if (opts.origin !== null) headers.Origin = opts.origin ?? ORIGIN;
      if (opts.csrf !== false) {
        if (typeof opts.csrf === 'string') headers['X-CSRF-Token'] = opts.csrf;
        else {
          if (!this.csrf) await this.refreshCsrf();
          headers['X-CSRF-Token'] = this.csrf as string;
        }
      }
    }
    const res = await this.raw(method, path, {
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    let parsed: any = null;
    const text = await res.text();
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = text;
    }
    // La session change le jeton CSRF : on le redemandera au besoin.
    if (res.headers.getSetCookie().some((l) => /^(__Host-)?csrf=/.test(l))) this.csrf = null;
    return { status: res.status, body: parsed, headers: res.headers };
  }

  get = <T = any>(path: string) => this.req<T>('GET', path);
  post = <T = any>(path: string, body?: unknown, opts?: Parameters<Client['req']>[3]) =>
    this.req<T>('POST', path, body ?? {}, opts);
  patch = <T = any>(path: string, body?: unknown) => this.req<T>('PATCH', path, body ?? {});
  put = <T = any>(path: string, body?: unknown) => this.req<T>('PUT', path, body ?? {});
  del = <T = any>(path: string) => this.req<T>('DELETE', path);
}

/** Capture le code d'amorçage écrit dans les logs du Worker. */
export async function getBootstrapCode(client: Client): Promise<string> {
  const spy = vi.spyOn(console, 'info');
  try {
    const res = await client.get('/api/auth/bootstrap');
    if (!res.body.needsBootstrap) throw new Error('Pas d’amorçage nécessaire');
    for (const call of spy.mock.calls) {
      const m = /\[BOOTSTRAP\].*: ([A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{4})/.exec(String(call[0]));
      if (m) return m[1] as string;
    }
    throw new Error('Code d’amorçage introuvable dans les logs');
  } finally {
    spy.mockRestore();
  }
}

export const PASSWORD = 'correct-horse-battery';

/** Secret TOTP des admins créés par `bootstrapAdmin`. */
export const ADMIN_TOTP_SECRET = 'JBSWY3DPEHPK3PXP';

/**
 * Double authentification active, sans code à la connexion ni panel Admin verrouillé : les tests qui ne portent
 * pas dessus partent d'un admin prêt à l'emploi.
 */
export async function secureAdmin(
  username: string,
  opts: { skipLogin?: boolean; unlock?: boolean } = {},
): Promise<void> {
  const { getPasswordIdentity, savePasswordData } = await import('../src/services/accounts');
  const userId = await userIdOf(username);
  const pw = (await getPasswordIdentity(env, userId))!;
  await savePasswordData(env, pw.identity, {
    ...pw.data,
    totp: { secret: ADMIN_TOTP_SECRET, enabled: true, skipLogin: opts.skipLogin ?? true },
  });
  if (opts.unlock ?? true) await unlockSessions(userId);
}

/** Reconnexion par mot de passe (un changement de rôle ferme les sessions). À appeler avant `secureAdmin`. */
export async function signIn(client: Client, username: string): Promise<void> {
  const res = await client.post('/api/auth/login', { username, password: PASSWORD });
  if (res.status !== 200) throw new Error(`login failed ${res.status}`);
}

/** Déverrouille le panel Admin sur les sessions en cours du compte. */
export async function unlockSessions(userId: string): Promise<void> {
  await env.DB.prepare('UPDATE sessions SET admin_unlocked_until_ts = ? WHERE user_id = ?')
    .bind(Math.floor(Date.now() / 1000) + 900, userId)
    .run();
}

/** Crée le premier admin via l'amorçage, prêt à l'emploi (voir `secureAdmin`) ; retourne le client connecté. */
export async function bootstrapAdmin(username = 'admin', ip?: string): Promise<Client> {
  const c = await bootstrapRawAdmin(username, ip);
  await secureAdmin(username.trim().toLowerCase());
  return c;
}

/** Premier admin tel que l'amorçage le crée : sans double authentification. */
export async function bootstrapRawAdmin(username = 'admin', ip?: string): Promise<Client> {
  const c = new Client(ip);
  const code = await getBootstrapCode(c);
  const res = await c.post('/api/auth/bootstrap', {
    code,
    username,
    password: PASSWORD,
    displayName: 'Admin',
    acceptPrivacy: true,
  });
  if (res.status !== 201)
    throw new Error(`bootstrap failed ${res.status} ${JSON.stringify(res.body)}`);
  return c;
}

/** Active une fonctionnalité Google en simulant l'aller-retour OAuth (fetch Google mocké). */
export async function connectGoogle(
  client: Client,
  feature: 'calendar' | 'gmail' | 'gmail_send' | 'gmail_modify' | null,
): Promise<string | null> {
  const res = await client.post('/api/google/connect', { feature });
  const state = new URL(res.body.url).searchParams.get('state')!;
  const cb = await client.raw(
    'GET',
    `/api/auth/google/callback?code=auth-code&state=${encodeURIComponent(state)}`,
  );
  return cb.headers.get('Location');
}

/** Crée un utilisateur « user » via une invitation ; retourne le client connecté. */
export async function registerUser(username: string, ip = '198.51.100.200'): Promise<Client> {
  const { createInvitation } = await import('../src/services/invitations');
  const inv = await createInvitation(env, { kind: 'invite', createdBy: null });
  const c = new Client(ip);
  const res = await c.post('/api/auth/register', {
    token: inv.token,
    username,
    password: PASSWORD,
    displayName: username,
    acceptPrivacy: true,
  });
  if (res.status !== 201) throw new Error(`register failed ${res.status}`);
  return c;
}

export async function userIdOf(username: string): Promise<string> {
  const r = await env.DB.prepare(
    "SELECT user_id FROM identities WHERE provider = 'password' AND provider_subject = ?",
  )
    .bind(username)
    .first<{ user_id: string }>();
  return r!.user_id;
}
