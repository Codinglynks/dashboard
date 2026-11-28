import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { normalizeTimetable } from '@panel/shared';
import { bootstrapAdmin, resetDb } from './helpers';
import { edHandler, installFetchMock, newEdState, type EdMockState } from './mocks';

let ed: EdMockState;
let mock: ReturnType<typeof installFetchMock>;

beforeEach(async () => {
  await resetDb();
  ed = newEdState();
  mock = installFetchMock(edHandler(ed));
});
afterEach(() => mock.restore());

describe('normalizeTimetable', () => {
  it('convertit l’heure locale de l’établissement en ISO et ignore les cours sans horaire', () => {
    const events = normalizeTimetable(
      [
        { id: 2, start_date: '2026-12-01 10:00', end_date: '2026-12-01 11:00', matiere: 'H' },
        { id: 1, start_date: '2026-12-01 08:00', end_date: '2026-12-01 09:00', matiere: 'M' },
        { id: 3, start_date: 'n/a', end_date: '2026-12-01 09:00' },
        { id: 4, start_date: '2026-12-01 12:00', end_date: '2026-12-01 11:00' },
      ],
      'Europe/Paris',
    );
    expect(events.map((e) => e.subject)).toEqual(['M', 'H']);
    // Paris en hiver = UTC+1.
    expect(events[0]!.start).toBe('2026-12-01T07:00:00.000Z');
  });
});

describe('GET /api/ecoledirecte/timetable', () => {
  it('renvoie les cours de la période pour l’élève sélectionné', async () => {
    const admin = await bootstrapAdmin('admin');
    await admin.post('/api/ecoledirecte/link', {
      identifiant: ed.identifiant,
      password: ed.password,
    });
    const res = await admin.get('/api/ecoledirecte/timetable?start=2026-12-01&end=2026-12-07');
    expect(res.status).toBe(200);
    expect(res.body.events).toHaveLength(2);
    expect(res.body.events[0]).toMatchObject({
      subject: 'MATHEMATIQUES',
      room: 'B12',
      cancelled: false,
    });
    expect(res.body.events[1]).toMatchObject({ subject: 'HISTOIRE', room: null, cancelled: true });
  });

  it('refuse une période invalide ou trop longue', async () => {
    const admin = await bootstrapAdmin('admin');
    await admin.post('/api/ecoledirecte/link', {
      identifiant: ed.identifiant,
      password: ed.password,
    });
    const bad = await admin.get('/api/ecoledirecte/timetable?start=hier&end=demain');
    expect(bad.status).toBe(400);
    const long = await admin.get('/api/ecoledirecte/timetable?start=2026-01-01&end=2026-06-01');
    expect(long.status).toBe(400);
  });

  it('demande une reconnexion quand le jeton a expiré', async () => {
    const admin = await bootstrapAdmin('admin');
    await admin.post('/api/ecoledirecte/link', {
      identifiant: ed.identifiant,
      password: ed.password,
    });
    ed.tokenValid = false;
    const res = await admin.get('/api/ecoledirecte/timetable?start=2026-12-01&end=2026-12-07');
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('reauth_required');
  });
});
