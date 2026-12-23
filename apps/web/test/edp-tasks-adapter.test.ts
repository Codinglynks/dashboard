// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { Task } from '@panel/shared';
import {
  findTaskByNumericId,
  isPanelItem,
  mergeTasksIntoHomeworks,
  panelTaskNumericId,
  remapUpcomingAssignments,
  revisionOf,
  routeDone,
  stripPanelItems,
  taskNotebookDate,
  taskToEdpHomework,
  type EdpHomeworks,
} from '../src/edp/tasks-adapter';
import { clearHTML } from '../src/vendor/edp/utils/html';

const TZ = 'Europe/Paris';
const TODAY = '2026-11-30';
const STUDENT = 4242;

function task(over: Partial<Task> = {}): Task {
  return {
    id: 'task-1',
    title: 'Préparer l’exposé',
    description: null,
    estimatedMinutes: null,
    priority: 'normal',
    dueAt: '2026-12-02T22:59:00.000Z',
    status: 'todo',
    source: 'manual',
    sourceRef: null,
    sourceUrl: null,
    scheduledStart: null,
    scheduledEnd: null,
    calendarEventId: null,
    createdAt: '2026-11-28T10:00:00.000Z',
    updatedAt: '2026-11-28T10:00:00.000Z',
    completedAt: null,
    linkedRef: null,
    linkedDate: null,
    linkedSubject: null,
    ...over,
  };
}

/** Devoirs École Directe, forme de `sortNextHomeworks` d'EDP. */
function edHomeworks(): EdpHomeworks {
  return {
    '2026-12-02': [
      { id: 111, type: 'task', subject: 'MATHEMATIQUES', subjectCode: 'MATHS', isDone: false },
      {
        id: 112,
        type: 'task',
        subject: 'FRANCAIS',
        subjectCode: 'FRANC',
        isDone: false,
        isInterrogation: true,
      },
    ],
    '2026-12-03': [{ id: 120, type: 'task', subject: 'ANGLAIS', isDone: true }],
  };
}

const opts = { tz: TZ, today: TODAY, studentId: STUDENT, edExpected: true };

describe('séances de révision', () => {
  const session = task({
    title: 'Réviser : FRANCAIS',
    planId: 'plan-1',
    dueAt: '2026-12-01T22:59:00.000Z',
    scheduledStart: '2026-12-01T16:30:00.000Z',
    scheduledEnd: '2026-12-01T17:15:00.000Z',
    linkedRef: `${STUDENT}:112`,
    linkedDate: '2026-12-02',
    linkedSubject: 'FRANCAIS',
  });

  it('s’affichent le jour où elles ont lieu, avec leur heure et leur contrôle', () => {
    expect(taskNotebookDate(session, TZ, TODAY)).toBe('2026-12-01');
    const merged = mergeTasksIntoHomeworks(edHomeworks(), [session], opts)!;
    expect(merged['2026-12-01']!.map((i) => i.subject)).toEqual(['Réviser : FRANCAIS']);
    expect(merged['2026-12-02']).toHaveLength(2);
    const item = taskToEdpHomework(session, TZ);
    expect(item.panelBadge).toBe('17:30');
  });

  it('signale un contrôle déplacé ou annulé sur les séances de son plan', () => {
    const changes = new Map([['plan-1', { kind: 'cancelled', key: 'cancelled' } as const]]);
    const other = { ...session, id: 'autre', planId: 'plan-2' };
    const merged = mergeTasksIntoHomeworks(edHomeworks(), [session, other], {
      ...opts,
      examChanges: changes,
    })!;
    const badges = merged['2026-12-01']!.map((i) => i.panelBadge);
    expect(badges.sort()).toEqual(['17:30', 'contrôle annulé']);
  });

  it('retrouve le plan d’un contrôle, sauf s’il n’a plus de séance', () => {
    const plan = {
      id: 'plan-1',
      homeworkRef: `${STUDENT}:112`,
      subject: 'FRANCAIS',
      examDate: '2026-12-02',
      dismissedChange: null,
    };
    expect(revisionOf(plan.homeworkRef, [plan], [session, task()])).toEqual({
      plan,
      sessions: [session],
    });
    expect(revisionOf(plan.homeworkRef, [plan], [task()])).toBeNull();
    expect(revisionOf(`${STUDENT}:111`, [plan], [session])).toBeNull();
  });
});

describe('conversion tâche → devoir EDP', () => {
  it('donne un id négatif stable et les champs lus par Task / DetailedTask', () => {
    const t = task({
      priority: 'urgent',
      description: 'Diaporama\n10 diapositives',
      estimatedMinutes: 90,
    });
    const item = taskToEdpHomework(t);
    expect(item.id).toBe(panelTaskNumericId('task-1'));
    expect(item.id).toBeLessThan(0);
    expect(panelTaskNumericId('task-1')).toBe(item.id); // stable d'un rendu à l'autre
    expect(panelTaskNumericId('task-2')).not.toBe(item.id);
    expect(item).toMatchObject({
      type: 'task',
      subject: 'Préparer l’exposé',
      subjectCode: 'PERSO',
      teacher: 'Perso',
      addDate: t.createdAt,
      isDone: false,
      isInterrogation: false,
      files: [],
      sessionContent: '',
      sessionContentFiles: [],
      panelBadge: 'urgent',
    });
    expect(isPanelItem(item)).toBe(true);
    expect(isPanelItem({ id: 111, type: 'task' })).toBe(false);
    expect(findTaskByNumericId([t], item.id)).toBe(t);
  });

  it('encode la description comme un contenu École Directe, texte saisi affiché tel quel', () => {
    const item = taskToEdpHomework(
      task({ description: 'Lire <b>tout</b> & résumer\nchapitre 2', estimatedMinutes: 30 }),
    );
    const html = clearHTML(item.content, undefined, false) as HTMLElement;
    expect(html.textContent).toContain('Lire <b>tout</b> & résumer');
    expect(html.querySelector('b')).toBeNull();
    expect(html.querySelector('br')).not.toBeNull();
    expect(html.textContent).toContain('Durée estimée : 30 min');
  });

  it('ne laisse jamais le contenu vide (sinon EDP affiche un squelette)', () => {
    const html = clearHTML(taskToEdpHomework(task()).content, undefined, false) as HTMLElement;
    expect(html.textContent).toBe('Aucune description.');
  });

  it('badge seulement pour les priorités hautes', () => {
    expect(taskToEdpHomework(task({ priority: 'high' })).panelBadge).toBe('prioritaire');
    expect(taskToEdpHomework(task({ priority: 'normal' })).panelBadge).toBeNull();
    expect(taskToEdpHomework(task({ priority: 'low' })).panelBadge).toBeNull();
    expect(taskToEdpHomework(task({ status: 'done' })).isDone).toBe(true);
  });
});

describe('jour d’affichage', () => {
  it('échéance dans le fuseau, sans échéance : aujourd’hui, faite : jour de réalisation', () => {
    expect(taskNotebookDate(task({ dueAt: '2026-12-02T23:30:00.000Z' }), TZ, TODAY)).toBe(
      '2026-12-03',
    );
    expect(taskNotebookDate(task({ dueAt: null }), TZ, TODAY)).toBe(TODAY);
    expect(
      taskNotebookDate(
        task({ dueAt: null, status: 'done', completedAt: '2026-11-20T08:00:00.000Z' }),
        TZ,
        TODAY,
      ),
    ).toBe('2026-11-20');
    expect(
      taskNotebookDate(
        task({ linkedRef: '4242:112', linkedDate: '2026-12-02', dueAt: '2026-12-01T10:00:00Z' }),
        TZ,
        TODAY,
      ),
    ).toBe('2026-12-02');
  });
});

describe('fusion et tri par jour', () => {
  it('garde les devoirs en tête (mêmes objets) et trie les tâches par priorité puis échéance', () => {
    const ed = edHomeworks();
    const merged = mergeTasksIntoHomeworks(
      ed,
      [
        task({ id: 'b', title: 'Basse', priority: 'low' }),
        task({ id: 'u', title: 'Urgente', priority: 'urgent' }),
        task({ id: 'n2', title: 'Normale tard', dueAt: '2026-12-02T20:00:00.000Z' }),
        task({ id: 'n1', title: 'Normale tôt', dueAt: '2026-12-02T08:00:00.000Z' }),
      ],
      opts,
    )!;
    const day = merged['2026-12-02']!;
    expect(day.slice(0, 2)).toEqual(ed['2026-12-02']);
    expect(day[0]).toBe(ed['2026-12-02']![0]);
    expect(day.slice(2).map((i) => i.subject)).toEqual([
      'Urgente',
      'Normale tôt',
      'Normale tard',
      'Basse',
    ]);
    expect(merged['2026-12-03']).toBe(ed['2026-12-03']); // journée sans tâche : inchangée
    expect(ed['2026-12-02']).toHaveLength(2); // le magasin École Directe n'est pas modifié
  });

  it('crée la journée d’une tâche sans devoir et place les tâches sans échéance aujourd’hui', () => {
    const merged = mergeTasksIntoHomeworks(edHomeworks(), [task({ dueAt: null })], opts)!;
    expect(merged[TODAY]!.map((i) => i.subject)).toEqual(['Préparer l’exposé']);
  });

  it('place une tâche liée juste après son devoir', () => {
    const merged = mergeTasksIntoHomeworks(
      edHomeworks(),
      [
        task({ id: 'autre', title: 'Autre', priority: 'urgent' }),
        task({
          id: 'rev',
          title: 'Réviser le contrôle',
          linkedRef: '4242:111',
          linkedDate: '2026-12-02',
          linkedSubject: 'MATHEMATIQUES',
        }),
      ],
      opts,
    )!;
    expect(merged['2026-12-02']!.map((i) => i.subject)).toEqual([
      'MATHEMATIQUES',
      'Réviser le contrôle',
      'FRANCAIS',
      'Autre',
    ]);
  });

  it('avec Pronote, rattache la tâche par sa référence préfixée, jamais par celle d’École Directe', () => {
    const linked = (linkedRef: string) =>
      task({
        id: linkedRef,
        title: linkedRef,
        linkedRef,
        linkedDate: '2026-12-02',
        linkedSubject: 'MATHEMATIQUES',
      });
    const merged = mergeTasksIntoHomeworks(
      edHomeworks(),
      [linked('4242:111'), linked('pronote:4242:111')],
      { ...opts, school: 'pronote' },
    )!;
    expect(merged['2026-12-02']!.map((i) => i.subject)).toEqual([
      'MATHEMATIQUES',
      'pronote:4242:111',
      'FRANCAIS',
      '4242:111',
    ]);
  });

  it('affiche une tâche liée le jour du devoir même si ce jour n’est pas encore chargé', () => {
    const merged = mergeTasksIntoHomeworks(
      {},
      [task({ linkedRef: '4242:999', linkedDate: '2026-12-10', linkedSubject: 'SVT' })],
      opts,
    )!;
    expect(merged['2026-12-10']).toHaveLength(1);
  });

  it('attend les devoirs École Directe avant d’afficher quoi que ce soit (squelette d’EDP)', () => {
    expect(mergeTasksIntoHomeworks(undefined, [task()], opts)).toBeUndefined();
    const withoutEd = mergeTasksIntoHomeworks(undefined, [task()], { ...opts, edExpected: false });
    expect(Object.keys(withoutEd!)).toEqual(['2026-12-02']);
    expect(mergeTasksIntoHomeworks(undefined, [], { ...opts, edExpected: false })).toEqual({});
  });
});

describe('dédoublonnage', () => {
  it('n’affiche jamais une tâche dérivée ni une tâche importée pour un devoir présent', () => {
    const merged = mergeTasksIntoHomeworks(
      edHomeworks(),
      [
        task({ id: 'derivee', source: 'ecoledirecte', sourceRef: '4242:111' }),
        task({ id: 'ancienne', source: 'ecoledirecte', sourceRef: '4242:555' }),
        task({ id: 'doublon', source: 'gmail', sourceRef: '4242:112' }),
        task({ id: 'mail', source: 'gmail', sourceRef: 'msg-1', title: 'Mail' }),
      ],
      opts,
    )!;
    const subjects = Object.values(merged)
      .flat()
      .map((i) => i.subject);
    expect(subjects.filter((s) => s === 'Préparer l’exposé')).toHaveLength(0);
    expect(subjects).toContain('Mail');
    expect(subjects.filter((s) => s === 'MATHEMATIQUES')).toHaveLength(1);
  });
});

describe('écriture et contrôles à venir', () => {
  it('retire les tâches et les journées créées pour elles avant l’écriture', () => {
    const ed = edHomeworks();
    const merged = mergeTasksIntoHomeworks(ed, [task(), task({ id: 'x', dueAt: null })], opts)!;
    const stripped = stripPanelItems(merged, ed);
    expect(stripped).toEqual(ed);
    expect(TODAY in stripped).toBe(false);
    // Une journée École Directe vide (déjà chargée) est conservée.
    expect(stripPanelItems({ '2026-12-05': [] }, { '2026-12-05': [] })).toEqual({
      '2026-12-05': [],
    });
  });

  it('recalcule l’index des contrôles décalés par une tâche liée', () => {
    const merged = mergeTasksIntoHomeworks(
      edHomeworks(),
      [task({ linkedRef: '4242:111', linkedDate: '2026-12-02' })],
      opts,
    );
    const upcoming = [
      { date: '2026-12-02', id: 112, index: 1, subject: 'FRANCAIS' },
      { id: 'dummy0' },
    ];
    expect(remapUpcomingAssignments(upcoming, merged)).toEqual([
      { date: '2026-12-02', id: 112, index: 2, subject: 'FRANCAIS' },
      { id: 'dummy0' },
    ]);
  });
});

describe('routage de « effectué »', () => {
  it('envoie les ids positifs à École Directe et les tâches à l’API tasks', () => {
    const tasks = [task({ id: 'a' }), task({ id: 'b' })];
    const a = panelTaskNumericId('a');
    const b = panelTaskNumericId('b');
    expect(routeDone({ tasksDone: [111, a], tasksNotDone: [b, 120, -1] }, tasks)).toEqual({
      ed: { tasksDone: [111], tasksNotDone: [120] },
      panel: [
        { taskId: 'a', status: 'done' },
        { taskId: 'b', status: 'todo' },
      ],
    });
  });
});
