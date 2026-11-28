import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EdBrowserError,
  edAnswerQcm,
  edFetchAll,
  edGetQcm,
  edLogin,
  resetEdFetchPatch,
  setEdTransport,
} from '../src/ed/client';

/**
 * Le client navigateur repose sur la librairie BlocksDirecte (protocole de l'application mobile).
 * Ces tests simulent École Directe avec ses réponses réelles (codes 200/250/505/520, en-tête 2fa-token).
 */

interface Call {
  url: URL;
  init: RequestInit;
  payload: any;
}
let calls: Call[] = [];

const b64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const json = (body: unknown, headers: Record<string, string> = {}, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });

function mock(handler: (path: string, payload: any, init: RequestInit) => Response) {
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: URL | string, init: RequestInit = {}) => {
      const url = new URL(String(input));
      const payload = JSON.parse(new URLSearchParams(String(init.body ?? '')).get('data') ?? '{}');
      calls.push({ url, init, payload });
      return handler(url.pathname, payload, init);
    }),
  );
}

beforeEach(() => {
  setEdTransport();
  resetEdFetchPatch();
});
afterEach(() => vi.unstubAllGlobals());

const account = { id: 4242, typeCompte: 'E', prenom: 'Camille', nom: 'Dupont', identifiant: 'c.d' };
const loginOk = { code: 200, token: 'tok-1', data: { accounts: [account] } };
const header = (init: RequestInit, name: string) => (init.headers as Record<string, string>)[name];

describe('client École Directe (navigateur, librairie BlocksDirecte)', () => {
  it('se connecte directement à École Directe avec le protocole mobile', async () => {
    mock(() => json(loginOk));
    const res = await edLogin('camille.d', 'Mot2Passe&Ed%1');
    expect(res).toMatchObject({
      kind: 'ok',
      token: 'tok-1',
      account: { id: 4242, displayName: 'Camille Dupont', identifiant: 'camille.d' },
    });
    const call = calls[0]!;
    expect(call.url.origin + call.url.pathname).toBe('https://api.ecoledirecte.com/v3/login.awp');
    expect(call.url.searchParams.get('v')).toBe('8.0.0');
    expect(call.payload).toMatchObject({
      identifiant: 'camille.d',
      motdepasse: 'Mot2Passe&Ed%1',
      isReLogin: false,
    });
    expect(header(call.init, 'X-Token')).toBeUndefined();
  });

  it("n'appelle que api.ecoledirecte.com (aucun appel vers le serveur Panel)", async () => {
    mock((path) =>
      path.endsWith('login.awp') ? json(loginOk) : json({ code: 200, token: 't', data: {} }),
    );
    const login = await edLogin('x', 'y');
    if (login.kind === 'ok') await edFetchAll(login.token, 4242);
    expect(calls.length).toBeGreaterThan(1);
    expect(calls.every((c) => c.url.origin === 'https://api.ecoledirecte.com')).toBe(true);
  });

  it('mappe les erreurs : identifiants, CORS, blocage', async () => {
    mock(() =>
      json({ code: 505, token: '', message: 'Identifiant et/ou mot de passe invalide !' }),
    );
    await expect(edLogin('x', 'y')).rejects.toMatchObject({ code: 'bad_credentials' });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    resetEdFetchPatch();
    const err = (await edLogin('x', 'y').catch((e: unknown) => e)) as EdBrowserError;
    expect(err).toBeInstanceOf(EdBrowserError);
    expect(err.code).toBe('cors');

    mock(() => new Response('no', { status: 403 }));
    await expect(edLogin('x', 'y')).rejects.toMatchObject({ code: 'blocked' });
  });

  it('gère la double authentification (QCM) puis se reconnecte avec cn/cv', async () => {
    mock((path, payload, init) => {
      if (path.endsWith('login.awp')) {
        return payload.cn === 'cn-ok' && payload.cv === 'cv-ok'
          ? json(loginOk)
          : json({ code: 250, token: '' }, { '2fa-token': 'tok-mfa' });
      }
      if (path.endsWith('doubleauth.awp') && !payload.choix) {
        expect(header(init, '2fa-token')).toBe('tok-mfa');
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
        : json({ code: 505, message: 'mauvaise réponse' });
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
    expect(second).toMatchObject({ kind: 'ok', token: 'tok-1' });
  });

  it('récupère devoirs (détail des 3 prochains jours) et notes pour l’élève choisi', async () => {
    const days = ['2099-12-01', '2099-12-02', '2099-12-03', '2099-12-04'];
    mock((path, _payload, init) => {
      expect(header(init, 'X-Token')).toBeTruthy();
      if (/\/Eleves\/4242\/cahierdetexte\.awp$/i.test(path)) {
        return json({
          code: 200,
          token: 'tok-2',
          data: Object.fromEntries(
            days.map((d, i) => [d, [{ matiere: 'MATHS', idDevoir: 100 + i, effectue: i === 1 }]]),
          ),
        });
      }
      const detail = /cahierdetexte\/(\d{4}-\d{2}-\d{2})\.awp/.exec(path);
      if (detail) {
        const i = days.indexOf(detail[1]!);
        return json({
          code: 200,
          token: 'tok-2',
          data: {
            matieres: [
              {
                aFaire: { idDevoir: 100 + i, contenu: b64(`<p>Exercice ${i} &amp; révisions</p>`) },
              },
            ],
          },
        });
      }
      expect(path).toMatch(/\/eleves\/4242\/notes\.awp$/i);
      return json({
        code: 200,
        token: 'tok-3',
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
    expect(calls.filter((c) => /cahierdetexte\/\d/.test(c.url.pathname))).toHaveLength(3);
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
    expect(r.token).toBe('tok-3'); // jeton renouvelé
  });

  it('signale un jeton expiré (code 520) au lieu d’importer des données vides', async () => {
    mock(() => json({ code: 520, token: '', message: 'Token invalide' }));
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
  const sdk = async () =>
    (await import('corsfix')).default as unknown as { fetch: ReturnType<typeof vi.fn> };

  it('passe par le SDK Corsfix avec l’URL École Directe réelle, sans extension', async () => {
    const s = await sdk();
    s.fetch.mockReset();
    s.fetch.mockResolvedValue(json(loginOk));
    const direct = vi.fn();
    vi.stubGlobal('fetch', direct);
    resetEdFetchPatch();
    setEdTransport({ corsfix: true });
    const res = await edLogin('x', 'y');
    expect(res.kind).toBe('ok');
    expect(direct).not.toHaveBeenCalled();
    expect(s.fetch).toHaveBeenCalledTimes(1);
    expect(String(s.fetch.mock.calls[0]![0])).toBe(
      'https://api.ecoledirecte.com/v3/login.awp?v=8.0.0',
    );
  });

  it('explique les refus du proxy (limite gratuite)', async () => {
    const mod = await import('corsfix');
    const s = await sdk();
    s.fetch.mockReset();
    const CorsfixError = mod.CorsfixError as unknown as new (code: string) => Error;
    s.fetch.mockRejectedValue(new CorsfixError('free_tier_transfer_limit'));
    vi.stubGlobal('fetch', vi.fn());
    resetEdFetchPatch();
    setEdTransport({ corsfix: true });
    const err = (await edLogin('x', 'y').catch((e: unknown) => e)) as EdBrowserError;
    expect(err.code).toBe('proxy');
    expect(err.message).toContain('10 Mo');
  });

  it('réessaie une fois sur 502 puis explique la panne avec le statut Corsfix', async () => {
    const s = await sdk();
    s.fetch.mockReset();
    s.fetch.mockImplementation(
      async () =>
        new Response('Bad Gateway', {
          status: 502,
          headers: { 'x-corsfix-status': 'target_unreachable' },
        }),
    );
    vi.stubGlobal('fetch', vi.fn());
    resetEdFetchPatch();
    setEdTransport({ corsfix: true });
    const err = (await edLogin('x', 'y').catch((e: unknown) => e)) as EdBrowserError;
    expect(err.code).toBe('unavailable');
    expect(err.message).toContain('HTTP 502');
    expect(err.message).toContain('target_unreachable');
    expect(s.fetch).toHaveBeenCalledTimes(2); // un seul nouvel essai
  });

  it('utilise le relais configuré plutôt que le SDK si une base est fournie', async () => {
    mock(() => json(loginOk));
    resetEdFetchPatch();
    setEdTransport({ base: 'https://relais.exemple.fr/v3/', corsfix: true });
    await edLogin('x', 'y');
    expect(calls[0]!.url.toString()).toBe('https://relais.exemple.fr/v3/login.awp?v=8.0.0');
  });
});
