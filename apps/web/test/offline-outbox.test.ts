import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Task } from '@panel/shared';
import { ApiError, canRetryLater } from '../src/api';
import {
  applyToHomeworkDay,
  applyToHomeworkList,
  applyToTasks,
  flushOutbox,
  pendingCount,
  queueHomeworkDone,
  queueTaskStatus,
  readOutbox,
  setOutboxSchool,
  setOutboxUser,
} from '../src/edp/outbox';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
});

const offline = new ApiError(0, 'network', 'hors ligne');
const limited = new ApiError(429, 'rate_limited', 'limite atteinte');

function task(id: string, status: Task['status']): Task {
  return { id, status, completedAt: null } as Task;
}

beforeEach(() => {
  store.clear();
  setOutboxSchool('ecoledirecte');
  setOutboxUser('u1');
});

describe('actions hors ligne du cahier de textes', () => {
  it('garde la dernière valeur de chaque devoir et tâche, par compte', () => {
    queueHomeworkDone([1, 2], []);
    queueHomeworkDone([], [2]);
    queueTaskStatus('t1', 'done');
    expect(readOutbox()).toEqual({ homework: { 1: true, 2: false }, tasks: { t1: 'done' } });
    expect(pendingCount()).toBe(3);
    setOutboxUser('u2');
    expect(pendingCount()).toBe(0);
    setOutboxUser(null);
    queueTaskStatus('t2', 'done');
    expect(pendingCount()).toBe(0);
  });

  it('s’applique aux données affichées (liste, journée, tâches)', () => {
    queueHomeworkDone([10], [11]);
    queueTaskStatus('t1', 'done');
    const list = applyToHomeworkList({
      '2026-12-02': [
        { idDevoir: 10, effectue: false },
        { idDevoir: 11, effectue: true },
        { idDevoir: 12, effectue: false },
      ],
    });
    expect(list['2026-12-02']!.map((h) => h.effectue)).toEqual([true, false, false]);
    const day = applyToHomeworkDay([
      { id: 10, aFaire: { effectue: false } },
      { id: 12, contenuDeSeance: {} },
    ]);
    expect((day[0]!.aFaire as { effectue: boolean }).effectue).toBe(true);
    expect(day[1]).toEqual({ id: 12, contenuDeSeance: {} });
    const [t1, t2] = applyToTasks([task('t1', 'todo'), task('t2', 'todo')]);
    expect(t1!.status).toBe('done');
    expect(t1!.completedAt).not.toBeNull();
    expect(t2!.status).toBe('todo');
  });

  it('envoie au retour de la connexion et ne garde que ce qui n’a pas pu partir', async () => {
    queueHomeworkDone([10], [11]);
    queueTaskStatus('t1', 'done');
    queueTaskStatus('t2', 'todo');
    const homework = vi.fn().mockResolvedValue({ ok: true });
    const sendTask = vi.fn().mockResolvedValueOnce({}).mockRejectedValueOnce(offline);
    expect(await flushOutbox({ homework, task: sendTask, canRetryLater })).toBe(true);
    expect(homework).toHaveBeenCalledWith([10], [11], 'ecoledirecte');
    expect(readOutbox()).toEqual({ homework: {}, tasks: { t2: 'todo' } });
  });

  it('abandonne une action refusée par le serveur', async () => {
    queueTaskStatus('supprimee', 'done');
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await flushOutbox({
      homework: vi.fn(),
      task: vi.fn().mockRejectedValue(new ApiError(404, 'not_found', 'Introuvable')),
      canRetryLater,
    });
    expect(pendingCount()).toBe(0);
    errors.mockRestore();
  });

  it.each([
    ['toujours hors ligne', offline],
    ['limite de requêtes atteinte', limited],
  ])('%s : rien n’est perdu', async (_, err) => {
    queueHomeworkDone([10], []);
    queueTaskStatus('t1', 'done');
    await flushOutbox({
      homework: vi.fn().mockRejectedValue(err),
      task: vi.fn(),
      canRetryLater,
    });
    expect(pendingCount()).toBe(2);
  });

  it('n’envoie pas à une source scolaire les devoirs cochés pour une autre, sans les perdre', async () => {
    setOutboxSchool('pronote');
    queueHomeworkDone([7], []);
    queueTaskStatus('t1', 'done');
    setOutboxSchool('ecoledirecte');
    expect(readOutbox()).toEqual({ homework: {}, tasks: { t1: 'done' } });
    const homework = vi.fn().mockResolvedValue(undefined);
    const sendTask = vi.fn().mockResolvedValue(undefined);
    await flushOutbox({ homework, task: sendTask, canRetryLater });
    expect(homework).not.toHaveBeenCalled();
    expect(sendTask).toHaveBeenCalledWith('t1', 'done');
    // Les devoirs Pronote ne sont pas perdus : ils repartent quand Pronote est de nouveau affiché.
    setOutboxSchool('pronote');
    expect(readOutbox()).toEqual({ homework: { 7: true }, tasks: {} });
  });

  it('garde la source du début de l’envoi si l’affichage change pendant l’envoi', async () => {
    setOutboxSchool('ecoledirecte');
    queueHomeworkDone([3], []);
    setOutboxSchool('pronote');
    queueHomeworkDone([9], []);
    const homework = vi.fn().mockImplementation(async () => {
      setOutboxSchool('ecoledirecte');
    });
    await flushOutbox({ homework, task: vi.fn(), canRetryLater });
    expect(homework).toHaveBeenCalledWith([9], [], 'pronote');
    // Le devoir École Directe n'a été ni envoyé ni effacé.
    expect(readOutbox()).toEqual({ homework: { 3: true }, tasks: {} });
    setOutboxSchool('pronote');
    expect(readOutbox()).toEqual({ homework: {}, tasks: {} });
  });
});
