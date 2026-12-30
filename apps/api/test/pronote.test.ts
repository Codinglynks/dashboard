import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  PronoteError,
  pronoteFetch,
  pronoteHostAllowed,
  schoolYearRange,
  setPronoteAllowedHosts,
  setPronoteClient,
  toPronoteError,
  type PronoteAssignment,
  type PronoteClient,
  type PronoteCredentials,
  type PronoteErrorCode,
  type PronoteLesson,
  type PronoteSession,
} from '../src/integrations/pronote';
import { numericId, subjectCode } from '../src/services/pronote-adapter';
import { bootstrapAdmin, registerUser, resetDb, type Client } from './helpers';

/**
 * Intégration Pronote. Le client pawnote est remplacé par un faux (aucune requête réseau) : ces tests
 * vérifient le rattachement, le jeton de reconnexion, la sérialisation des appels et le format des réponses.
 */

const URL_PRONOTE = 'https://0000000a.index-education.net/pronote';

interface FakeState {
  password: string;
  /** Jeton attendu à la prochaine reconnexion (renouvelé à chaque connexion, comme Pronote). */
  token: string;
  tokenCounter: number;
  logins: { kind: 'password' | 'qr' | 'token'; credentials?: PronoteCredentials }[];
  done: Record<string, boolean>;
  refuseToken: boolean;
  doubleAuth: boolean;
  inFlight: number;
  maxInFlight: number;
  restores: number;
  /** Élèves du compte (les identifiants de ressource changent à chaque session, comme dans Pronote). */
  students: { id: string; name: string; className: string }[];
  /** Emploi du temps. */
  lessons: PronoteLesson[];
  lessonsError?: PronoteErrorCode;
  /** Appelé pendant une reconnexion par jeton, une fois le jeton consommé. */
  onTokenLogin?: () => Promise<void>;
  /** Appelé pendant chaque lecture Pronote. */
  onRead?: () => Promise<void>;
}

let state: FakeState;

const d = (y: number, m: number, day: number, h = 0, min = 0) => new Date(y, m - 1, day, h, min);

/** Identifiant Pronote d'un objet, propre à la session en cours. */
const sessionId = (id: string) => `${id}#s${state.tokenCounter}`;
const baseId = (id: string) => id.split('#')[0]!;

function fakeSession(): PronoteSession {
  return {
    user: { resources: state.students.map((s) => ({ id: sessionId(s.id) })) },
  } as unknown as PronoteSession;
}

function nextLogin(username: string, deviceUUID: string) {
  state.tokenCounter += 1;
  state.token = `jeton-${state.tokenCounter}`;
  return {
    session: fakeSession(),
    credentials: {
      url: URL_PRONOTE,
      kind: 'student' as const,
      username,
      token: state.token,
      deviceUUID,
    },
    displayName: 'DUPONT Camille',
    resources: state.students.map((s) => ({
      id: sessionId(s.id),
      name: s.name,
      className: s.className,
      establishment: 'Lycée',
    })),
  };
}

const subject = (name: string) => ({ id: name, name, inGroups: false });
const period = {
  id: 'P1',
  name: 'Trimestre 1',
  kind: 1,
  startDate: d(2026, 9, 1),
  endDate: d(2026, 11, 30),
};

function assignments(): PronoteAssignment[] {
  const deadline = new Date();
  deadline.setDate(deadline.getDate() + 1);
  deadline.setHours(0, 0, 0, 0);
  return ['A1', 'A2'].map((id, i) => ({
    id: sessionId(id),
    subject: subject(i === 0 ? 'MATHÉMATIQUES' : 'ANGLAIS LV1'),
    description: i === 0 ? '<p>Exercices 1 à 4</p>' : 'Apprendre le vocabulaire',
    backgroundColor: '#ffffff',
    done: state.done[id] ?? false,
    deadline,
    attachments:
      i === 0
        ? [
            {
              kind: 1,
              name: 'fiche.pdf',
              url: `${URL_PRONOTE}/FichiersExternes/abc/fiche.pdf`,
              id: 'F1',
            },
            { kind: 0, name: 'Manuel', url: 'https://manuel.example/chapitre-3', id: 'L1' },
          ]
        : [],
    difficulty: 0,
    themes: [],
    return: { kind: 0, canUpload: false },
  }));
}

/** Cours de 8 h à 9 h, avec M. Robert en B12. */
const lesson = (day: Date, name: string, over: Partial<PronoteLesson> = {}): PronoteLesson => ({
  id: `C-${name}-${day.getTime()}`,
  is: 'lesson',
  startDate: new Date(day.getFullYear(), day.getMonth(), day.getDate(), 8),
  endDate: new Date(day.getFullYear(), day.getMonth(), day.getDate(), 9),
  blockLength: 1,
  blockPosition: 0,
  weekNumber: 15,
  kind: 0,
  canceled: false,
  exempted: false,
  test: false,
  virtualClassrooms: [],
  personalNames: [],
  teacherNames: ['M. Robert'],
  classrooms: ['B12'],
  groupNames: [],
  subject: subject(name),
  backgroundColor: '#7e88e8',
  ...over,
});

async function track<T>(run: () => Promise<T>): Promise<T> {
  state.inFlight += 1;
  state.maxInFlight = Math.max(state.maxInFlight, state.inFlight);
  try {
    await new Promise((r) => setTimeout(r, 20));
    await state.onRead?.();
    return await run();
  } finally {
    state.inFlight -= 1;
  }
}

const fakeClient: PronoteClient = {
  async loginPassword(input) {
    state.logins.push({ kind: 'password' });
    if (input.password !== state.password) throw new PronoteError('bad_credentials');
    if (state.doubleAuth) throw new PronoteError('double_auth');
    return nextLogin(input.username, input.deviceUUID);
  },
  async loginQr(input) {
    state.logins.push({ kind: 'qr' });
    if (input.pin !== '1234') throw new PronoteError('qr_refused');
    return nextLogin('camille.dupont', input.deviceUUID);
  },
  async loginToken(credentials) {
    state.logins.push({ kind: 'token', credentials });
    // Réponse de Pronote : les appels concurrents attendent le verrou pendant ce temps.
    await new Promise((r) => setTimeout(r, 30));
    if (state.refuseToken || credentials.token !== state.token)
      throw new PronoteError('bad_credentials');
    const login = nextLogin(credentials.username, credentials.deviceUUID);
    await state.onTokenLogin?.();
    return login;
  },
  restore() {
    state.restores += 1;
    return fakeSession();
  },
  save: () => ({ information: {}, instance: {}, user: {}, resourceId: sessionId('R1') }),
  useResource() {},
  tabPeriods: (_s, tab) =>
    tab === 'grades' ? { periods: [period] } : { periods: [period], defaultPeriod: period },
  assignments: (_s, start, end) =>
    track(async () => assignments().filter((a) => a.deadline >= start && a.deadline <= end)),
  setAssignmentDone: (_s, id, done) =>
    track(async () => {
      state.done[baseId(id)] = done;
    }),
  lessonContents: () => track(async () => []),
  lessons: (_s, start, end) =>
    track(async () => {
      if (state.lessonsError) throw new PronoteError(state.lessonsError);
      return state.lessons.filter((l) => l.startDate >= start && l.endDate <= end);
    }),
  grades: () =>
    track(async () => ({
      subjectsAverages: [
        {
          subject: subject('MATHÉMATIQUES'),
          student: { kind: 0, points: 15.25 },
          class_average: { kind: 0, points: 11.8 },
          backgroundColor: '#fff',
        },
      ],
      overallAverage: { kind: 0, points: 14.5 },
      grades: [
        {
          id: 'G1',
          value: { kind: 0, points: 15.5 },
          outOf: { kind: 0, points: 20 },
          date: d(2026, 10, 9),
          subject: subject('MATHÉMATIQUES'),
          average: { kind: 0, points: 12.4 },
          coefficient: 2,
          comment: 'Interrogation — suites',
          isBonus: false,
          isOptional: false,
          isOutOf20: false,
        },
        {
          id: 'G2',
          value: { kind: 1, points: 0 },
          outOf: { kind: 0, points: 20 },
          date: d(2026, 11, 26),
          subject: subject('SVT'),
          coefficient: 1,
          comment: '',
          isBonus: false,
          isOptional: false,
          isOutOf20: false,
        },
        {
          id: 'G3',
          value: { kind: 6, points: 0 },
          outOf: { kind: 0, points: 20 },
          date: d(2026, 11, 27),
          subject: subject('SVT'),
          coefficient: 1,
          comment: 'Contrôle',
          isBonus: false,
          isOptional: false,
          isOutOf20: false,
        },
      ],
    })) as never,
  notebook: () =>
    track(async () => ({
      absences: [],
      delays: [
        {
          id: 'D1',
          date: d(2026, 10, 6, 8, 10),
          minutes: 10,
          justified: true,
          shouldParentsJustify: false,
          administrativelyFixed: false,
          isReasonUnknown: false,
          reason: 'Transport',
        },
      ],
      punishments: [],
      observations: [],
      precautionaryMeasures: [],
    })),
  discussions: () =>
    track(async () => ({
      folders: [],
      items: [
        {
          creator: 'M. Fontaine',
          date: d(2026, 12, 1, 9, 30),
          participantsMessageID: 'M1',
          subject: 'Sortie au musée',
          numberOfMessagesUnread: 1,
        },
      ],
    })) as never,
  discussionMessages: () =>
    track(async () => ({
      sents: [
        {
          id: 'm1',
          content: 'Bonjour,\nla sortie a lieu jeudi.',
          creationDate: d(2026, 12, 1, 9, 30),
          author: { name: 'M. Fontaine', kind: 3 },
        },
      ],
    })) as never,
};

beforeEach(async () => {
  await resetDb();
  state = {
    password: 'secret',
    token: '',
    tokenCounter: 0,
    logins: [],
    done: {},
    refuseToken: false,
    doubleAuth: false,
    inFlight: 0,
    maxInFlight: 0,
    restores: 0,
    students: [{ id: 'R1', name: 'DUPONT Camille', className: '1G3' }],
    lessons: [lesson(d(2026, 12, 14), 'MATHÉMATIQUES', { canceled: true, status: 'Cours annulé' })],
  };
  setPronoteClient(fakeClient);
});
afterEach(() => setPronoteClient(null));

async function linked() {
  const admin = await bootstrapAdmin('admin');
  const res = await admin.post('/api/pronote/link', {
    url: `${URL_PRONOTE}/eleve.html?login=true`,
    kind: 'student',
    identifiant: 'camille.dupont',
    password: 'secret',
  });
  expect(res.status).toBe(200);
  return admin;
}

/** `idDevoir` du devoir de mathématiques, tel que le cahier de textes l'affiche. */
async function mathsHomeworkId(admin: Awaited<ReturnType<typeof linked>>): Promise<number> {
  const list = await admin.get('/api/pronote/homework');
  const items = Object.values(list.body.days as Record<string, any[]>).flat();
  return items.find((h) => h.codeMatiere === 'MATHEMATIQUES').idDevoir;
}

/** Oublie la session enregistrée : le prochain appel se reconnecte avec le jeton. */
const expireSession = () => env.DB.prepare('UPDATE pronote_accounts SET session_enc = NULL').run();

describe('rattachement', () => {
  it('rattache le compte, garde le jeton (jamais le mot de passe) et normalise l’adresse', async () => {
    const admin = await linked();
    const status = await admin.get('/api/pronote/status');
    expect(status.body).toMatchObject({
      linked: true,
      url: URL_PRONOTE,
      displayName: 'DUPONT Camille',
      needsReauth: false,
      students: [{ name: 'DUPONT Camille', className: '1G3' }],
    });
    expect(status.body.selectedStudentId).toBe(numericId('R1#s1'));
    // Le nom du titulaire n'est conservé que chiffré.
    const label = await env.DB.prepare('SELECT label FROM pronote_accounts').first<{
      label: null;
    }>();
    expect(label?.label).toBeNull();
    const row = await env.DB.prepare('SELECT data_enc FROM pronote_accounts').first<{
      data_enc: string;
    }>();
    expect(row?.data_enc).not.toContain('secret');
    expect(row?.data_enc).not.toContain('jeton');
  });

  it('rattache le compte par QR code, et le reste après une reconnexion par jeton', async () => {
    const admin = await bootstrapAdmin('admin');
    const hex = '0123456789abcdef'.repeat(2);
    const qr = JSON.stringify({
      avecPageConnexion: false,
      jeton: hex,
      login: hex,
      url: `${URL_PRONOTE}/mobile.eleve.html`,
    });
    const link = (body: object) => admin.post('/api/pronote/link/qr', body);

    expect((await link({ qr, pin: '12' })).status).toBe(400);
    const autre = await link({ qr: 'https://exemple.fr', pin: '1234' });
    expect(autre.body.error.code).toBe('pronote_qr_invalid');
    const ailleurs = await link({
      qr: qr.replace('index-education.net', 'exemple.fr'),
      pin: '1234',
    });
    expect(ailleurs.body.error.code).toBe('pronote_host_not_allowed');
    expect(state.logins).toHaveLength(0);
    const faux = await link({ qr, pin: '9999' });
    expect(faux.status).toBe(400);
    expect(faux.body.error.code).toBe('pronote_qr_refused');

    expect((await link({ qr, pin: '1234' })).status).toBe(200);
    expect((await admin.get('/api/pronote/status')).body).toMatchObject({ linked: true, qr: true });
    await expireSession();
    expect((await admin.get('/api/pronote/homework')).status).toBe(200);
    expect(state.logins.at(-1)?.kind).toBe('token');
    expect((await admin.get('/api/pronote/status')).body.qr).toBe(true);
  });

  it('refuse une adresse non https et des identifiants invalides', async () => {
    const admin = await bootstrapAdmin('admin');
    const http = await admin.post('/api/pronote/link', {
      url: 'http://exemple.fr/pronote',
      identifiant: 'a',
      password: 'secret',
    });
    expect(http.status).toBe(400);
    const ailleurs = await admin.post('/api/pronote/link', {
      url: 'https://intranet.exemple.fr/pronote',
      identifiant: 'a',
      password: 'secret',
    });
    expect(ailleurs.status).toBe(400);
    expect(ailleurs.body.error.code).toBe('pronote_host_not_allowed');
    expect(state.logins).toHaveLength(0);
    const bad = await admin.post('/api/pronote/link', {
      url: URL_PRONOTE,
      identifiant: 'a',
      password: 'faux',
    });
    expect(bad.status).toBe(401);
    expect(bad.body.error.code).toBe('invalid_credentials');
  });

  it('signale la double authentification non prise en charge', async () => {
    state.doubleAuth = true;
    const admin = await bootstrapAdmin('admin');
    const res = await admin.post('/api/pronote/link', {
      url: URL_PRONOTE,
      identifiant: 'a',
      password: 'secret',
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('pronote_double_auth');
  });

  it('un compte Pronote ne peut être rattaché qu’à un seul utilisateur', async () => {
    await linked();
    const bob = await registerUser('bob');
    const res = await bob.post('/api/pronote/link', {
      url: URL_PRONOTE,
      identifiant: 'camille.dupont',
      password: 'secret',
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('pronote_already_linked');
  });

  it('détache le compte, avec ses objectifs de moyenne', async () => {
    const admin = await linked();
    const { students } = (await admin.get('/api/pronote/status')).body;
    const goals = `/api/pronote/goals/${students[0].id}`;
    const goal = { period: '2026:A001', subject: 'MATHEMATIQUES', target: 15, coef: 1 };
    expect((await admin.put(goals, goal)).status).toBe(200);
    expect((await admin.get(goals)).body.goals).toEqual([goal]);
    expect((await admin.del('/api/pronote')).status).toBe(200);
    expect(await env.DB.prepare('SELECT * FROM grade_goals').first()).toBeNull();
    expect((await admin.get('/api/pronote/status')).body.linked).toBe(false);
    expect((await admin.get('/api/pronote/homework')).body.error.code).toBe('pronote_not_linked');
  });
});

describe('données au format École Directe', () => {
  it('cahier de textes : liste, détail du jour et pièces jointes', async () => {
    const admin = await linked();
    const list = await admin.get('/api/pronote/homework');
    expect(list.status).toBe(200);
    const [date, items] = Object.entries(list.body.days as Record<string, any[]>)[0]!;
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      matiere: 'MATHÉMATIQUES',
      codeMatiere: 'MATHEMATIQUES',
      aFaire: true,
      idDevoir: expect.any(Number),
      effectue: false,
    });

    // Les identifiants ne dépendent pas de la session Pronote.
    await expireSession();
    const day = await admin.get(`/api/pronote/homework/${date}`);
    const maths = day.body.matieres[0];
    expect(maths.id).toBe(items[0].idDevoir);
    const html = new TextDecoder().decode(
      Uint8Array.from(atob(maths.aFaire.contenu), (ch) => ch.charCodeAt(0)),
    );
    expect(html).toContain('Exercices 1 à 4');
    expect(html).toContain('href="https://manuel.example/chapitre-3"');
    expect(maths.aFaire.documents).toEqual([
      expect.objectContaining({ libelle: 'fiche.pdf', type: 'FICHIER_CDT' }),
    ]);
  });

  it('coche un devoir dans Pronote, même après une nouvelle session', async () => {
    const admin = await linked();
    const id = await mathsHomeworkId(admin);
    await expireSession();
    const res = await admin.put('/api/pronote/homework/done', { done: [id], notDone: [] });
    expect(res.status).toBe(200);
    expect(state.done.A1).toBe(true);
  });

  it('un devoir introuvable dans Pronote : 404, sa tâche dérivée n’est pas cochée', async () => {
    const admin = await linked();
    const created = await admin.post('/api/pronote/homework/123/task', {
      date: '2026-12-22',
      subject: 'Mathématiques',
    });
    const res = await admin.put('/api/pronote/homework/done', { done: [123], notDone: [] });
    expect(res.status).toBe(404);
    const row = await env.DB.prepare('SELECT status FROM tasks WHERE id = ?')
      .bind(created.body.task.id)
      .first<{ status: string }>();
    expect(row?.status).toBe('todo');
  });

  it('limite le nombre de devoirs cochés par envoi', async () => {
    const admin = await linked();
    const ids = Array.from({ length: 21 }, (_, i) => i + 1);
    const res = await admin.put('/api/pronote/homework/done', { done: ids, notDone: [] });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('too_many_homework');
  });

  it('crée une tâche dérivée dans l’espace de noms Pronote, puis la coche avec le devoir', async () => {
    const admin = await linked();
    const id = await mathsHomeworkId(admin);
    const created = await admin.post(`/api/pronote/homework/${id}/task`, {
      date: '2026-12-22',
      subject: 'Mathématiques',
    });
    expect(created.status).toBe(200);
    const status = await admin.get('/api/pronote/status');
    expect(created.body.task.sourceRef).toBe(`pronote:${status.body.selectedStudentId}:${id}`);
    await admin.put('/api/pronote/homework/done', { done: [id], notDone: [] });
    const row = await env.DB.prepare('SELECT status FROM tasks WHERE id = ?')
      .bind(created.body.task.id)
      .first<{ status: string }>();
    expect(row?.status).toBe('done');
  });

  describe('évaluations de l’emploi du temps', () => {
    /** Demain (jour des devoirs du faux Pronote), plus `days`. */
    const inDays = (days: number) => {
      const day = new Date();
      return new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1 + days);
    };
    const homework = async (admin: Client) => {
      const { body } = await admin.get('/api/pronote/homework');
      return {
        complete: body.complete as boolean,
        items: Object.entries(body.days as Record<string, any[]>).flatMap(([date, list]) =>
          list.map((h) => ({ date, ...h })),
        ),
      };
    };
    const html = (content: string) =>
      new TextDecoder().decode(Uint8Array.from(atob(content), (ch) => ch.charCodeAt(0)));

    it('le devoir de la même matière ce jour-là devient un contrôle, dans la liste et le détail', async () => {
      state.lessons = [
        lesson(inDays(0), 'MATHÉMATIQUES', { test: true }),
        lesson(inDays(0), 'ANGLAIS LV1'),
      ];
      const admin = await linked();
      const { items, complete } = await homework(admin);
      expect(complete).toBe(true);
      expect(items.map((h) => [h.matiere, h.interrogation])).toEqual([
        ['MATHÉMATIQUES', true],
        ['ANGLAIS LV1', false],
      ]);
      const day = await admin.get(`/api/pronote/homework/${items[0].date}`);
      expect(day.body.matieres.map((m: any) => [m.id, m.interrogation])).toEqual(
        items.map((h) => [h.idDevoir, h.interrogation]),
      );
      // Un seul identifiant par devoir, évaluation ou non : la case et le plan de révision suivent.
      state.lessons = [];
      await env.DB.prepare('DELETE FROM ed_cache').run();
      const after = await homework(admin);
      expect(after.items.map((h) => h.idDevoir)).toEqual(items.map((h) => h.idDevoir));
      expect(after.items.some((h) => h.interrogation)).toBe(false);
    });

    it('ignore un cours annulé, une autre matière et un autre jour', async () => {
      state.lessons = [
        lesson(inDays(0), 'MATHÉMATIQUES', { test: true, canceled: true }),
        lesson(inDays(3), 'MATHÉMATIQUES', { test: true }),
      ];
      const { items } = await homework(await linked());
      expect(items.filter((h) => h.interrogation).map((h) => h.matiere)).toEqual(['MATHÉMATIQUES']);
      expect(items.find((h) => h.interrogation).date).toBe(items.at(-1).date);
      expect(items).toHaveLength(3);
    });

    it('sans devoir, elle s’affiche comme un contrôle, une fois par matière et par jour', async () => {
      const second = inDays(2);
      state.lessons = [
        lesson(second, 'SVT', { test: true }),
        lesson(second, 'SVT', {
          test: true,
          startDate: new Date(second.getTime() + 10 * 3600_000),
          endDate: new Date(second.getTime() + 11 * 3600_000),
          classrooms: [],
        }),
      ];
      const admin = await linked();
      const { items } = await homework(admin);
      const exam = items.at(-1);
      expect(items).toHaveLength(3);
      expect(exam).toMatchObject({
        matiere: 'SVT',
        interrogation: true,
        aFaire: true,
        donneLe: '',
      });
      await expireSession();
      const day = await admin.get(`/api/pronote/homework/${exam.date}`);
      expect(day.body.matieres).toHaveLength(1);
      const [detail] = day.body.matieres;
      expect(detail).toMatchObject({
        id: exam.idDevoir,
        nomProf: 'M. Robert',
        interrogation: true,
        aFaire: { idDevoir: exam.idDevoir, effectue: false },
      });
      expect(html(detail.aFaire.contenu)).toBe(
        '<p>Évaluation de 08:00 à 09:00, salle B12 et de 10:00 à 11:00.</p>',
      );
    });

    it('sans devoir, « Effectué » reste dans Panel et n’est jamais envoyé à Pronote', async () => {
      state.lessons = [lesson(inDays(2), 'SVT', { test: true })];
      const admin = await linked();
      const exam = (await homework(admin)).items.at(-1);
      const maths = await mathsHomeworkId(admin);
      const planned = await admin.post(`/api/pronote/homework/${exam.idDevoir}/task`, {
        date: exam.date,
        subject: 'SVT',
      });
      const restores = state.restores;
      const put = (body: object) => admin.put('/api/pronote/homework/done', body);
      expect((await put({ done: [exam.idDevoir] })).status).toBe(200);
      expect(state.restores).toBe(restores);
      expect(state.done).toEqual({});
      const isDone = async () => {
        const day = await admin.get(`/api/pronote/homework/${exam.date}`);
        return [
          (await homework(admin)).items.at(-1).effectue,
          day.body.matieres[0].aFaire.effectue,
          (await admin.get('/api/tasks')).body.tasks.find((t: any) => t.id === planned.body.task.id)
            .status,
        ];
      };
      expect(await isDone()).toEqual([true, true, 'done']);
      // Avec un vrai devoir dans le même envoi : seul celui-ci part à Pronote.
      expect((await put({ done: [maths], notDone: [exam.idDevoir] })).status).toBe(200);
      expect(state.done).toEqual({ A1: true });
      expect(await isDone()).toEqual([false, false, 'todo']);
    });

    it('emploi du temps en panne : les devoirs s’affichent, et la liste se dit incomplète', async () => {
      state.lessonsError = 'unavailable';
      const admin = await linked();
      const { items, complete } = await homework(admin);
      expect(complete).toBe(false);
      expect(items.map((h) => h.interrogation)).toEqual([false, false]);
      const day = await admin.get(`/api/pronote/homework/${items[0].date}`);
      expect(day.body.matieres).toHaveLength(2);
    });

    it('détacher Pronote oublie les évaluations cochées', async () => {
      state.lessons = [lesson(inDays(2), 'SVT', { test: true })];
      const admin = await linked();
      const exam = (await homework(admin)).items.at(-1);
      await admin.put('/api/pronote/homework/done', { done: [exam.idDevoir] });
      const count = () =>
        env.DB.prepare('SELECT COUNT(*) AS n FROM evaluations_done').first<{ n: number }>();
      expect((await count())?.n).toBe(1);
      await admin.del('/api/pronote');
      expect((await count())?.n).toBe(0);
    });
  });

  it('notes, emploi du temps, vie scolaire et messagerie', async () => {
    const admin = await linked();
    const notes = await admin.get('/api/pronote/notes');
    expect(notes.body.periodes[0]).toMatchObject({
      codePeriode: 'A001',
      periode: 'Trimestre 1',
      dateDebut: '2026-09-01',
      ensembleMatieres: { moyenneGenerale: '14,5' },
    });
    // « Absent zéro » compte 0 dans la moyenne, comme dans Pronote.
    expect(notes.body.notes.map((n: any) => n.valeur)).toEqual(['15,5', 'Abs', '0']);
    expect(notes.body.notes[2].commentaire).toBe('Absent');
    expect(notes.body.notes[0]).toMatchObject({ coef: '2', noteSur: '20', moyenneClasse: '12,4' });

    const courses = await admin.get(
      '/api/pronote/timetable/courses?start=2026-12-14&end=2026-12-18',
    );
    expect(courses.body.courses[0]).toMatchObject({
      start_date: '2026-12-14 08:00',
      end_date: '2026-12-14 09:00',
      salle: 'B12',
      isAnnule: true,
    });

    const life = await admin.get('/api/pronote/schoollife');
    expect(life.body.absencesRetards[0]).toMatchObject({
      typeElement: 'Retard',
      libelle: '10 minutes',
      displayDate: 'mardi 6 octobre 2026',
    });

    const messages = await admin.get('/api/pronote/messages?folder=received');
    const summary = messages.body.messages.received[0];
    expect(summary).toMatchObject({ subject: 'Sortie au musée', read: false });
    const message = await admin.get(`/api/pronote/messages/${summary.id}?mode=destinataire`);
    const content = new TextDecoder().decode(
      Uint8Array.from(atob(message.body.content), (ch) => ch.charCodeAt(0)),
    );
    expect(content).toContain('M. Fontaine');
    expect(content).toContain('la sortie a lieu jeudi');

    expect((await admin.post('/api/pronote/messages/archive', { ids: [1] })).status).toBe(400);
  });
});

describe('session et jeton', () => {
  it('réutilise la session récente, puis se reconnecte avec le dernier jeton', async () => {
    const admin = await linked();
    await admin.get('/api/pronote/homework');
    expect(state.logins.filter((l) => l.kind === 'token')).toHaveLength(0);
    expect(state.restores).toBe(1);

    await expireSession();
    await admin.get('/api/pronote/schoollife');
    const tokenLogins = state.logins.filter((l) => l.kind === 'token');
    expect(tokenLogins).toHaveLength(1);
    expect(tokenLogins[0]?.credentials?.token).toBe('jeton-1');

    await expireSession();
    await admin.get('/api/pronote/notes');
    expect(state.logins.at(-1)?.credentials?.token).toBe('jeton-2');
  });

  it('un jeton refusé demande de se reconnecter (409 reauth_required)', async () => {
    const admin = await linked();
    await expireSession();
    state.refuseToken = true;
    const res = await admin.get('/api/pronote/homework');
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('reauth_required');
    expect((await admin.get('/api/pronote/status')).body.needsReauth).toBe(true);

    state.refuseToken = false;
    await admin.post('/api/pronote/link', {
      url: URL_PRONOTE,
      identifiant: 'camille.dupont',
      password: 'secret',
    });
    expect((await admin.get('/api/pronote/status')).body.needsReauth).toBe(false);
  });

  it('un jeton refusé n’est pas réessayé par les appels qui attendaient le verrou', async () => {
    const admin = await linked();
    await expireSession();
    state.refuseToken = true;
    const responses = await Promise.all([
      admin.get('/api/pronote/homework'),
      admin.get('/api/pronote/notes'),
      admin.get('/api/pronote/schoollife'),
      admin.get('/api/pronote/messages'),
    ]);
    expect(responses.map((r) => r.body.error?.code)).toEqual(Array(4).fill('reauth_required'));
    expect(state.logins.filter((l) => l.kind === 'token')).toHaveLength(1);
  });

  it('relit les élèves du compte à chaque reconnexion, sans changer l’élève choisi', async () => {
    const admin = await linked();
    const before = (await admin.get('/api/pronote/status')).body;
    state.students.push({ id: 'R2', name: 'DUPONT Léa', className: '6B' });
    await expireSession();
    expect((await admin.get('/api/pronote/schoollife')).status).toBe(200);
    const after = (await admin.get('/api/pronote/status')).body;
    expect(after.students.map((s: any) => s.name)).toEqual(['DUPONT Camille', 'DUPONT Léa']);
    expect(after.students[0].id).toBe(before.students[0].id);
    expect(after.selectedStudentId).toBe(before.selectedStudentId);
  });

  it('élève choisi retiré du compte : il faut en choisir un autre (409 student_required)', async () => {
    const admin = await linked();
    state.students = [
      { id: 'R2', name: 'DUPONT Léa', className: '6B' },
      { id: 'R3', name: 'DUPONT Noé', className: 'CM2' },
    ];
    await expireSession();
    const res = await admin.get('/api/pronote/schoollife');
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('student_required');
    const status = (await admin.get('/api/pronote/status')).body;
    expect(status.students).toHaveLength(2);
    expect(status.selectedStudentId).toBeNull();
  });

  it('n’envoie qu’une requête Pronote à la fois par compte', async () => {
    const admin = await linked();
    const responses = await Promise.all([
      admin.get('/api/pronote/homework'),
      admin.get('/api/pronote/notes'),
      admin.get('/api/pronote/schoollife'),
      admin.get('/api/pronote/messages'),
    ]);
    expect(responses.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    expect(state.maxInFlight).toBe(1);
  });

  it('respecte DISABLE_PRONOTE et l’isolation entre utilisateurs', async () => {
    await linked();
    const bob = await registerUser('bob');
    expect((await bob.get('/api/pronote/status')).body.linked).toBe(false);
    expect((await bob.get('/api/pronote/notes')).status).toBe(404);
  });
});

describe('codes matière', () => {
  it('distingue deux matières aux noms longs et proches', () => {
    expect(subjectCode('Mathématiques')).toBe('MATHEMATIQUES');
    const a = subjectCode('HISTOIRE-GEOGRAPHIE');
    const b = subjectCode('HISTOIRE-GEOGRAPHIE, GEOPOLITIQUE ET SCIENCES POLITIQUES');
    expect(a).not.toBe(b);
    expect(a).toHaveLength(16);
    expect(subjectCode('Histoire-géographie')).toBe(a);
  });
});

describe('verrou du compte', () => {
  const row = () =>
    env.DB.prepare('SELECT data_enc, lock_until FROM pronote_accounts').first<{
      data_enc: string;
      lock_until: number;
    }>();

  it('un appel qui a perdu son verrou n’écrase pas les données d’un autre appel', async () => {
    const admin = await linked();
    await expireSession();
    const before = (await row())!.data_enc;
    // Pendant la reconnexion, le verrou expire et un autre appel le prend.
    state.onTokenLogin = async () => {
      await env.DB.prepare('UPDATE pronote_accounts SET lock_until = ?')
        .bind(Date.now() + 600_000)
        .run();
    };
    const res = await admin.get('/api/pronote/notes');
    expect(res.status).toBe(502);
    const after = await row();
    expect(after!.data_enc).toBe(before);
    // Le verrou de l'autre appel n'est pas libéré par erreur.
    expect(after!.lock_until).toBeGreaterThan(Date.now());
  });

  it('compte occupé : la copie récente est servie sans attendre ni se reconnecter', async () => {
    const admin = await linked();
    const first = await admin.get('/api/pronote/notes');
    expect(first.status).toBe(200);
    await env.DB.prepare('UPDATE ed_cache SET fetched_at = ?')
      .bind(Date.now() - 120_000)
      .run();
    await env.DB.prepare('UPDATE pronote_accounts SET lock_until = ?')
      .bind(Date.now() + 600_000)
      .run();
    const logins = state.logins.length;
    const started = Date.now();
    const again = await admin.get('/api/pronote/notes');
    expect(again.status).toBe(200);
    expect(again.body).toEqual(first.body);
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(state.logins).toHaveLength(logins);
  });

  it('verrou perdu en fin d’appel : la requête échoue et rien n’est enregistré', async () => {
    const admin = await linked();
    const before = (await row())!.data_enc;
    state.onRead = async () => {
      state.onRead = undefined;
      await env.DB.prepare('UPDATE pronote_accounts SET lock_until = ?')
        .bind(Date.now() + 600_000)
        .run();
    };
    const res = await admin.get('/api/pronote/notes');
    expect(res.status).toBe(502);
    expect((await row())!.data_enc).toBe(before);
  });

  it('une réponse tardive ne remplit pas le cache d’un compte qui n’est plus rattaché', async () => {
    const admin = await linked();
    // Pendant la lecture, un autre compte Pronote prend la place de celui interrogé.
    state.onRead = async () => {
      state.onRead = undefined;
      await env.DB.prepare("UPDATE pronote_accounts SET subject = 'autre-compte'").run();
    };
    const res = await admin.get('/api/pronote/notes');
    expect(res.status).toBe(200);
    const cache = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM ed_cache WHERE key LIKE 'pronote:%'",
    ).first<{ n: number }>();
    expect(cache!.n).toBe(0);
  });
});

describe('client pawnote dans workerd', () => {
  it('se charge et traduit une page introuvable en « Pronote indisponible »', async () => {
    setPronoteClient(null);
    const { installFetchMock } = await import('./mocks');
    const mock = installFetchMock((call) =>
      call.url.hostname === 'test.index-education.net'
        ? new Response('<html>Introuvable</html>')
        : undefined,
    );
    try {
      const admin = await bootstrapAdmin('admin');
      const res = await admin.post('/api/pronote/link', {
        url: 'https://test.index-education.net/pronote/',
        identifiant: 'a',
        password: 'b',
      });
      expect(res.status).toBe(502);
      expect(res.body.error.code).toBe('pronote_unavailable');
      const page = mock.calls.find((c) => c.url.hostname === 'test.index-education.net');
      expect(page?.url.pathname).toBe('/pronote/mobile.eleve.html');
      expect(page?.url.searchParams.get('login')).toBe('true');
    } finally {
      mock.restore();
    }
  });
});

describe('adresses Pronote autorisées', () => {
  afterEach(() => setPronoteAllowedHosts(undefined));

  it('accepte index-education.net et les domaines ajoutés par l’instance', () => {
    expect(pronoteHostAllowed('0000000a.index-education.net')).toBe(true);
    expect(pronoteHostAllowed('index-education.net.exemple.fr')).toBe(false);
    expect(pronoteHostAllowed('fauxindex-education.net')).toBe(false);
    expect(pronoteHostAllowed('pronote.lycee.fr')).toBe(false);
    setPronoteAllowedHosts(' lycee.fr , *.college.fr ');
    expect(pronoteHostAllowed('pronote.lycee.fr')).toBe(true);
    expect(pronoteHostAllowed('PRONOTE.COLLEGE.FR')).toBe(true);
    expect(pronoteHostAllowed('lycee.fr.exemple.com')).toBe(false);
  });

  it('ne suit pas une redirection vers une autre adresse', async () => {
    const { installFetchMock } = await import('./mocks');
    const mock = installFetchMock((call) => {
      if (call.url.hostname === 'a.index-education.net')
        return call.url.pathname === '/pronote/'
          ? new Response(null, { status: 302, headers: { Location: '/pronote/suite' } })
          : new Response('ok');
      if (call.url.hostname === 'c.index-education.net')
        return new Response(null, {
          status: 302,
          headers: { Location: 'https://autre.index-education.net/pronote/' },
        });
      if (call.url.hostname === 'b.index-education.net')
        return new Response(null, {
          status: 302,
          headers: { Location: 'https://169.254.169.254/latest' },
        });
      return undefined;
    });
    try {
      // Redirection dans le même espace : suivie.
      expect((await pronoteFetch('https://a.index-education.net/pronote/')).status).toBe(200);
      expect(mock.calls.map((c) => c.url.pathname)).toEqual(['/pronote/', '/pronote/suite']);
      await expect(pronoteFetch('https://b.index-education.net/x')).rejects.toMatchObject({
        code: 'host_not_allowed',
      });
      await expect(pronoteFetch('https://intranet.exemple.fr/x')).rejects.toMatchObject({
        code: 'host_not_allowed',
      });
      await expect(pronoteFetch('http://a.index-education.net/x')).rejects.toMatchObject({
        code: 'host_not_allowed',
      });
      expect(mock.calls.some((c) => c.url.hostname === '169.254.169.254')).toBe(false);
      // Autre espace autorisé : les en-têtes de session ne le suivent pas.
      await expect(pronoteFetch('https://c.index-education.net/x')).rejects.toMatchObject({
        code: 'unavailable',
      });
      expect(mock.calls.some((c) => c.url.hostname === 'autre.index-education.net')).toBe(false);
    } finally {
      mock.restore();
    }
  });
});

describe('client pawnote : bornes et erreurs', () => {
  it('ramène une fenêtre à l’année scolaire', () => {
    const session = { instance: { firstDate: d(2026, 9, 1), lastDate: d(2027, 7, 4) } };
    expect(schoolYearRange(session, d(2026, 7, 12), d(2026, 9, 30))).toEqual({
      start: d(2026, 9, 1),
      end: d(2026, 9, 30),
    });
    expect(schoolYearRange(session, d(2027, 5, 1), d(2027, 9, 1))).toEqual({
      start: d(2027, 5, 1),
      end: d(2027, 7, 4),
    });
    expect(schoolYearRange(session, d(2026, 7, 1), d(2026, 8, 15))).toBeNull();
  });

  it('un message de l’espace (maintenance) n’impose pas de ressaisir le mot de passe', async () => {
    const pawnote = await import('pawnote');
    expect(toPronoteError(new pawnote.AuthenticateError('Espace fermé'))).toMatchObject({
      code: 'unavailable',
    });
    expect(toPronoteError(new pawnote.AccessDeniedError())).toMatchObject({
      code: 'access_denied',
    });
  });
});
