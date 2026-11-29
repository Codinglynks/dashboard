import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, setCsrfToken } from '../src/api';
import {
  edData,
  edDownload,
  edFileUrl,
  edTimetable,
  isNotLinkedError,
  isReauthError,
  localIsoDate,
  toEdpAccounts,
} from '../src/edp/data';

type Call = { url: string; init: RequestInit };
let calls: Call[];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function mockFetch(handler: (url: string, init: RequestInit) => Response) {
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ url, init });
      if (url === '/api/auth/csrf') return json({ csrfToken: 'tok' });
      return handler(url, init);
    }),
  );
}

beforeEach(() => setCsrfToken(null));
afterEach(() => vi.unstubAllGlobals());

describe('couche de données École Directe (src/edp/data.ts)', () => {
  it('n’appelle que /api/ecoledirecte/* sur la même origine, jamais École Directe', async () => {
    mockFetch(() => json({}));
    await edData.status();
    await edData.grades();
    await edData.homeworkList().catch(() => undefined);
    await edData.homeworkDay('2026-12-01');
    await edData.messages('received', 7);
    await edData.message(501, 'destinataire');
    await edData.markUnread([1]);
    await edData.archive([1]);
    await edData.unarchive([1]);
    await edData.deleteMessages([1]);
    await edData.moveMessages([1], 7);
    await edData.createFolder('Sorties');
    await edData.renameFolder(7, 'Voyages');
    await edData.deleteFolder(7);
    await edData.schoolLife();
    await edData.documents('2025-2026');
    await edData.setHomeworkDone([1], [2]);
    const apiCalls = calls.filter((c) => c.url !== '/api/auth/csrf');
    expect(apiCalls.length).toBeGreaterThan(10);
    for (const c of apiCalls) {
      expect(c.url.startsWith('/api/ecoledirecte/')).toBe(true);
      expect(c.url).not.toMatch(/ecoledirecte\.com|^https?:/);
    }
  });

  it('construit les requêtes attendues par le backend', async () => {
    mockFetch(() => json({ ok: true }));
    await edData.messages('archived', 0);
    await edData.moveMessages([3, 4], 9);
    await edData.setHomeworkDone([11], []);
    expect(calls.find((c) => c.url.startsWith('/api/ecoledirecte/messages?'))?.url).toBe(
      '/api/ecoledirecte/messages?folder=archived&classeur=0',
    );
    const move = calls.find((c) => c.url === '/api/ecoledirecte/messages/move');
    expect(move?.init.method).toBe('POST');
    expect(JSON.parse(String(move?.init.body))).toEqual({ ids: [3, 4], folderId: 9 });
    const done = calls.find((c) => c.url === '/api/ecoledirecte/homework/done');
    expect(done?.init.method).toBe('PUT');
    expect(JSON.parse(String(done?.init.body))).toEqual({ done: [11], notDone: [] });
    // Les mutations portent le jeton CSRF.
    expect((move?.init.headers as Record<string, string>)['X-CSRF-Token']).toBe('tok');
  });

  it('formate les dates en heure locale (AAAA-MM-JJ)', async () => {
    expect(localIsoDate(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05');
    mockFetch(() => json({ date: '2026-03-02', matieres: [] }));
    await edData.homeworkDay(new Date(2026, 2, 2, 8));
    expect(calls.at(-1)?.url).toBe('/api/ecoledirecte/homework/2026-03-02');
  });

  it('URL de téléchargement : encodée, même origine, idDevoir numérique uniquement', () => {
    expect(edFileUrl('FICHIER_CDT', 77, { idDevoir: 9101, name: 'fiche maths.pdf' })).toBe(
      '/api/ecoledirecte/files/FICHIER_CDT/77?idDevoir=9101&name=fiche+maths.pdf',
    );
    expect(edFileUrl('PIECE_JOINTE', 'a/../b', { idDevoir: 'abc' })).toBe(
      '/api/ecoledirecte/files/PIECE_JOINTE/a%2F..%2Fb',
    );
  });

  it('téléchargement : renvoie un Blob, ou une ApiError lisible', async () => {
    mockFetch(() => new Response('%PDF', { status: 200 }));
    const blob = await edDownload('NODEVOIR', 1);
    expect(await blob.text()).toBe('%PDF');

    mockFetch(() => json({ error: { code: 'reauth_required', message: 'Session expirée' } }, 409));
    const err = await edDownload('NODEVOIR', 1).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(isReauthError(err)).toBe(true);
  });

  it('reconnaît les erreurs « jeton expiré » et « non rattaché »', () => {
    expect(isReauthError(new ApiError(409, 'reauth_required', 'x'))).toBe(true);
    expect(isReauthError(new ApiError(409, 'student_required', 'x'))).toBe(false);
    expect(isNotLinkedError(new ApiError(404, 'ed_not_linked', 'x'))).toBe(true);
    expect(isNotLinkedError(new Error('x'))).toBe(false);
  });
});

describe('emploi du temps au format EDP', () => {
  it('enrichit les cours avec les devoirs du cahier de texte (comme fetchTimetable d’EDP)', async () => {
    mockFetch((url) => {
      if (url.startsWith('/api/ecoledirecte/timetable/courses')) {
        return json({
          courses: [
            {
              id: 1,
              matiere: 'MATHEMATIQUES',
              codeMatiere: 'MATHS',
              start_date: '2026-12-01 08:00',
              end_date: '2026-12-01 09:00',
            },
            {
              id: 2,
              matiere: 'FRANCAIS',
              codeMatiere: 'FRANC',
              start_date: '2026-12-01 09:00',
              end_date: '2026-12-01 10:00',
            },
          ],
        });
      }
      return json({
        days: {
          '2026-12-01': [
            {
              matiere: 'MATHEMATIQUES',
              codeMatiere: 'MATHS',
              aFaire: true,
              effectue: true,
              idDevoir: 9,
            },
          ],
        },
      });
    });
    const courses = await edTimetable(new Date(2026, 10, 30), new Date(2026, 11, 6));
    expect(calls[0]?.url).toBe(
      '/api/ecoledirecte/timetable/courses?start=2026-11-30&end=2026-12-06',
    );
    expect(courses[0]).toMatchObject({ devoirAFaire: true, homeworkDone: true });
    expect(courses[1]).toMatchObject({ devoirAFaire: false });
  });

  it('garde les cours si le cahier de texte est indisponible, mais remonte un jeton expiré', async () => {
    mockFetch((url) =>
      url.startsWith('/api/ecoledirecte/timetable/courses')
        ? json({
            courses: [
              {
                id: 1,
                matiere: 'SVT',
                start_date: '2026-12-01 08:00',
                end_date: '2026-12-01 09:00',
              },
            ],
          })
        : json({ error: { code: 'ecoledirecte_error', message: 'x' } }, 502),
    );
    expect(await edTimetable(new Date(2026, 11, 1), new Date(2026, 11, 1))).toHaveLength(1);

    mockFetch(() => json({ error: { code: 'reauth_required', message: 'x' } }, 409));
    await expect(edTimetable(new Date(2026, 11, 1), new Date(2026, 11, 1))).rejects.toSatisfy(
      isReauthError,
    );
  });
});

describe('profils EDP (accountsList)', () => {
  it('un élève : profil « E » avec le module de documents élève', () => {
    const [account] = toEdpAccounts(
      {
        linked: true,
        displayName: 'Camille Martin',
        students: [{ id: 12, name: 'Camille Martin', className: '1ère G3' }],
      },
      'Alex',
    );
    expect(account).toMatchObject({
      accountType: 'E',
      id: 12,
      firstName: 'Camille',
      lastName: 'Martin',
      class: ['1ère G3', '1ère G3'],
    });
    expect(account?.modules[0]).toMatchObject({ code: 'DOCUMENTS_ELEVE', enable: true });
  });

  it('compte parent : un profil par élève, module de documents famille', () => {
    const accounts = toEdpAccounts(
      {
        linked: true,
        displayName: 'Alex Martin',
        students: [
          { id: 1, name: 'Léo Martin' },
          { id: 2, name: 'Jeanne Marie Martin' },
        ],
      },
      'Alex',
    );
    expect(accounts.map((a) => a.id)).toEqual([1, 2]);
    expect(accounts[1]).toMatchObject({
      firstName: 'Jeanne Marie',
      lastName: 'Martin',
      accountType: 'P',
    });
    expect(accounts[0]?.modules[0]?.code).toBe('DOCUMENTS');
  });

  it('sans École Directe : un profil au nom de l’utilisateur du panel', () => {
    const accounts = toEdpAccounts(
      { linked: false, displayName: null, students: [] },
      'Sam Bernard',
    );
    expect(accounts).toHaveLength(1);
    expect(accounts[0]).toMatchObject({ firstName: 'Sam', lastName: 'Bernard', modules: [] });
  });
});
