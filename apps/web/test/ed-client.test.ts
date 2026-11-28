import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ED_BASE_URL } from '@panel/shared';
import {
  EdBrowserError,
  edAnswerQcm,
  edFetchAll,
  edGetQcm,
  edLogin,
  setEdTransport,
} from '../src/ed/client';

interface Call {
  url: string;
  init: RequestInit;
  payload: any;
}
let calls: Call[] = [];

const b64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const json = (body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json', ...headers },
  });

function mock(handler: (path: string, payload: any, init: RequestInit) => Response) {
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const raw = new URLSearchParams(String(init.body ?? '')).get('data') ?? '{}';
      const payload = JSON.parse(raw);
      calls.push({ url, init, payload });
      return handler(url.replace(ED_BASE_URL, ''), payload, init);
    }),
  );
}
afterEach(() => vi.unstubAllGlobals());
beforeEach(() => setEdTransport());

const account = { id: 4242, typeCompte: 'E', prenom: 'Camille', nom: 'Dupont' };

describe('client École Directe (navigateur)', () => {
  it('se connecte directement à École Directe, sans cookie ni en-tête superflu', async () => {
    mock(() => json({ code: 200, token: 'tok-1', data: { accounts: [account] } }));
    const res = await edLogin('camille.d', 'Mot2Passe&Ed%1');
    expect(res).toMatchObject({
      kind: 'ok',
      token: 'tok-1',
      account: { id: 4242, displayName: 'Camille Dupont', identifiant: 'camille.d' },
    });
    const call = calls[0]!;
    expect(call.url).toBe(`${ED_BASE_URL}/login.awp?v=4.75.0`);
    expect(call.init.credentials).toBe('omit');
    expect((call.init.headers as Record<string, string>)['X-Token']).toBeUndefined();
    expect((call.init.headers as Record<string, string>)['Content-Type']).toBe(
      'application/x-www-form-urlencoded',
    );
    expect(decodeURIComponent(call.payload.motdepasse)).toBe('Mot2Passe&Ed%1');
    expect(call.payload.identifiant).toBe('camille.d');
  });

  it("n'appelle jamais que api.ecoledirecte.com (aucun appel vers le serveur Panel)", async () => {
    mock((path) =>
      path.startsWith('/login')
        ? json({ code: 200, token: 't', data: { accounts: [account] } })
        : json({ code: 200, data: {} }),
    );
    const login = await edLogin('x', 'y');
    if (login.kind === 'ok') await edFetchAll(login.token, 4242);
    expect(calls.length).toBeGreaterThan(1);
    expect(calls.every((c) => c.url.startsWith('https://api.ecoledirecte.com/v3/'))).toBe(true);
  });

  it('mappe les erreurs : identifiants, CORS, blocage', async () => {
    mock(() => json({ code: 505, message: 'Identifiant et/ou mot de passe invalide !' }));
    await expect(edLogin('x', 'y')).rejects.toMatchObject({ code: 'bad_credentials' });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    const err = (await edLogin('x', 'y').catch((e: unknown) => e)) as EdBrowserError;
    expect(err).toBeInstanceOf(EdBrowserError);
    expect(err.code).toBe('cors');

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('no', { status: 403 })),
    );
    await expect(edLogin('x', 'y')).rejects.toMatchObject({ code: 'blocked' });
  });

  it('gère la double authentification (QCM) et renvoie le jeton appareil', async () => {
    mock((path, payload, init) => {
      if (path.startsWith('/login')) {
        return payload.fa?.[0]?.cn === 'cn-ok'
          ? json({ code: 200, token: 'tok-ok', data: { accounts: [account] } })
          : json({ code: 250, token: 'tok-mfa' });
      }
      if (path.includes('verbe=get')) {
        expect((init.headers as Record<string, string>)['X-Token']).toBe('tok-mfa');
        return json({
          code: 200,
          data: {
            question: b64('Capitale de la France ?'),
            propositions: [b64('Lyon'), b64('Paris')],
          },
        });
      }
      return payload.choix === b64('Paris')
        ? json({ code: 200, data: { cn: 'cn-ok', cv: 'cv-ok' } })
        : json({ code: 500 });
    });
    const first = await edLogin('x', 'y');
    expect(first).toEqual({ kind: 'mfa', token: 'tok-mfa' });
    const qcm = await edGetQcm('tok-mfa');
    expect(qcm.question).toBe('Capitale de la France ?');
    expect(qcm.propositions).toEqual(['Lyon', 'Paris']);
    await expect(edAnswerQcm('tok-mfa', qcm.rawPropositions[0]!)).rejects.toMatchObject({
      code: 'mfa_failed',
    });
    const fa = await edAnswerQcm('tok-mfa', qcm.rawPropositions[1]!);
    expect(fa).toEqual({ cn: 'cn-ok', cv: 'cv-ok' });
    const second = await edLogin('x', 'y', [fa]);
    expect(second).toMatchObject({ kind: 'ok', token: 'tok-ok' });
  });

  it('récupère devoirs (détail des 3 prochains jours) et notes, et renouvelle le jeton', async () => {
    const days = ['2099-12-01', '2099-12-02', '2099-12-03', '2099-12-04'];
    mock((path, _payload, init) => {
      expect((init.headers as Record<string, string>)['X-Token']).toBeTruthy();
      if (/cahierdetexte\.awp/.test(path)) {
        return json(
          {
            code: 200,
            data: Object.fromEntries(
              days.map((d, i) => [d, [{ matiere: 'MATHS', idDevoir: 100 + i, effectue: i === 1 }]]),
            ),
          },
          { 'x-token': 'tok-2' },
        );
      }
      const detail = /cahierdetexte\/(\d{4}-\d{2}-\d{2})\.awp/.exec(path);
      if (detail) {
        const i = days.indexOf(detail[1]!);
        return json({
          code: 200,
          data: {
            matieres: [
              {
                aFaire: { idDevoir: 100 + i, contenu: b64(`<p>Exercice ${i} &amp; révisions</p>`) },
              },
            ],
          },
        });
      }
      return json({
        code: 200,
        data: {
          notes: [
            {
              id: 1,
              devoir: 'DS',
              libelleMatiere: 'MATHS',
              date: '2026-11-20',
              valeur: '15,5',
              noteSur: '20',
              coef: '2',
            },
            { id: 2, valeur: '' },
          ],
        },
      });
    });
    const r = await edFetchAll('tok-1', 4242);
    expect(r.homework).toHaveLength(4);
    expect(r.homework[0]).toMatchObject({
      id: '100',
      subject: 'MATHS',
      dueDate: '2099-12-01',
      done: false,
      content: 'Exercice 0 & révisions',
    });
    expect(r.homework[1]!.done).toBe(true);
    expect(r.homework[3]!.content).toBe(''); // pas de détail au-delà de 3 jours
    expect(calls.filter((c) => /cahierdetexte\/\d/.test(c.url))).toHaveLength(3);
    expect(r.grades).toEqual([
      {
        id: '1',
        subject: 'MATHS',
        title: 'DS',
        date: '2026-11-20',
        value: '15,5',
        outOf: '20',
        coef: '2',
        classAverage: '',
      },
    ]);
    expect(r.token).toBeTruthy();
  });

  it('signale un jeton expiré', async () => {
    mock(() => json({ code: 520 }));
    await expect(edFetchAll('vieux', 4242)).rejects.toMatchObject({ code: 'token_expired' });
  });
});

vi.mock('corsfix', () => {
  class CorsfixError extends Error {
    code: string;
    ifYouAreUser?: string;
    constructor(code: string, ifYouAreUser?: string) {
      super(code);
      this.code = code;
      this.ifYouAreUser = ifYouAreUser;
    }
  }
  return { default: { fetch: vi.fn() }, CorsfixError };
});

describe('proxy Corsfix (SDK gratuit, côté navigateur)', () => {
  it('passe par le SDK Corsfix avec l’URL École Directe réelle, sans extension', async () => {
    const sdk = (await import('corsfix')).default as unknown as { fetch: ReturnType<typeof vi.fn> };
    sdk.fetch.mockResolvedValue(json({ code: 200, token: 't', data: { accounts: [account] } }));
    const direct = vi.fn();
    vi.stubGlobal('fetch', direct);
    setEdTransport({ corsfix: true });
    const res = await edLogin('x', 'y');
    expect(res.kind).toBe('ok');
    expect(direct).not.toHaveBeenCalled();
    expect(sdk.fetch).toHaveBeenCalledTimes(1);
    expect(sdk.fetch.mock.calls[0]![0]).toBe('https://api.ecoledirecte.com/v3/login.awp?v=4.75.0');
    expect((sdk.fetch.mock.calls[0]![1] as RequestInit).credentials).toBe('omit');
  });

  it('explique les refus du proxy (limite gratuite)', async () => {
    const mod = await import('corsfix');
    const sdk = mod.default as unknown as { fetch: ReturnType<typeof vi.fn> };
    const CorsfixError = mod.CorsfixError as unknown as new (code: string) => Error;
    sdk.fetch.mockRejectedValue(new CorsfixError('free_tier_transfer_limit'));
    setEdTransport({ corsfix: true });
    const err = (await edLogin('x', 'y').catch((e: unknown) => e)) as EdBrowserError;
    expect(err.code).toBe('proxy');
    expect(err.message).toContain('10 Mo');
  });

  it('utilise le relais configuré plutôt que le SDK si une base est fournie', async () => {
    setEdTransport({ base: 'https://relais.exemple.fr/v3/', corsfix: true });
    calls = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit = {}) => {
        calls.push({ url, init, payload: {} });
        return json({ code: 200, token: 't', data: { accounts: [account] } });
      }),
    );
    await edLogin('x', 'y');
    expect(calls[0]!.url).toBe('https://relais.exemple.fr/v3/login.awp?v=4.75.0');
  });
});
