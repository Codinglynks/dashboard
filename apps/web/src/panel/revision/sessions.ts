/**
 * Séances de la fenêtre « Réviser » : lignes modifiables, complétées par la répartition partagée avec l'API
 * (`proposeRevision`) à chaque changement de nombre ou de durée. Fonctions pures.
 */
import {
  localDateStr,
  proposeRevision,
  REVISION_MINUTES,
  revisionSessionProblem,
  zonedToUtcMs,
} from '@panel/shared';
import type { RevisionAvailability, Slot, Task } from '@panel/shared';
import { durationMinutes, minutesInDay } from '../../format';
import { toHHMM } from '../tasks/plan-time';

export interface SessionRow {
  key: string;
  /** Séance déjà enregistrée. */
  task?: Task;
  /** AAAA-MM-JJ */
  date: string;
  /** HH:MM */
  time: string;
  minutes: number;
  /** Objectif de la séance (`null` : aucun, le champ ne s'affiche pas). */
  objective: string | null;
  /** Enregistrée ou réglée à la main : un autre nombre de séances ne la déplace pas. */
  kept: boolean;
}

export interface Exam {
  /** AAAA-MM-JJ */
  date: string;
}

export const isDone = (row: SessionRow) => row.task?.status === 'done';

const toRow = (
  slot: Slot,
  tz: string,
  rest: Pick<SessionRow, 'key' | 'kept' | 'task' | 'objective'>,
) => ({
  ...rest,
  date: localDateStr(Date.parse(slot.start), tz),
  time: toHHMM(minutesInDay(slot.start, tz)),
  minutes: durationMinutes(slot.start, slot.end),
});

/** Séances d'un plan enregistré, de la première à la dernière. */
export function rowsOfPlan(tasks: Task[], tz: string): SessionRow[] {
  return tasks
    .filter((t) => t.scheduledStart && t.scheduledEnd)
    .sort((a, b) => a.scheduledStart!.localeCompare(b.scheduledStart!))
    .map((task) =>
      toRow({ start: task.scheduledStart!, end: task.scheduledEnd! }, tz, {
        key: task.id,
        task,
        objective: task.description,
        kept: true,
      }),
    );
}

/** Début et fin de la séance, ou `null` tant que le jour ou l'heure manque. */
export function rowSlot(row: SessionRow, tz: string): Slot | null {
  if (!row.date || !row.time) return null;
  const start = zonedToUtcMs(row.date, row.time, tz);
  if (Number.isNaN(start)) return null;
  return {
    start: new Date(start).toISOString(),
    end: new Date(start + row.minutes * 60_000).toISOString(),
  };
}

export interface Arrangement {
  rows: SessionRow[];
  /** Nombre de séances demandé. */
  wanted: number;
  /** La place manque : séances placées, durée demandée, et réglage qui en placerait plus. */
  shortage: {
    placed: number;
    minutes: number;
    alternative: { count: number; minutes: number } | null;
  } | null;
}

let created = 0;

/** Séances pour ce nombre et cette durée. Celles déjà faites ou réglées à la main restent à leur place. */
export function arrange(p: {
  rows: SessionRow[];
  exam: Exam;
  availability: RevisionAvailability;
  now: number;
  count?: number;
  minutes?: number;
}): Arrangement {
  const { timezone: tz } = p.availability;
  const minutes = p.minutes ?? REVISION_MINUTES.default;
  const done = p.rows.filter(isDone);
  const open = p.rows.filter((r) => r.kept && !isDone(r)).map((r) => ({ ...r, minutes }));
  // Moins de séances : les plus proches du contrôle restent.
  const kept = [
    ...done,
    ...(p.count === undefined
      ? open
      : open.slice(Math.max(0, open.length + done.length - p.count))),
  ];
  const { sessions, wanted, alternative } = proposeRevision({
    examDate: p.exam.date,
    availability: p.availability,
    now: p.now,
    count: p.count,
    minutes,
    kept: kept.flatMap((r) => rowSlot(r, tz) ?? []),
  });
  // Les objectifs déjà proposés passent aux séances replacées.
  const objectives = p.rows.filter((r) => !r.kept && !isDone(r)).map((r) => r.objective);
  const rows = [
    ...kept,
    ...sessions.map((s) =>
      toRow(s, tz, {
        key: `new-${++created}`,
        objective: objectives.shift() ?? null,
        kept: false,
      }),
    ),
  ].sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
  return {
    rows,
    wanted,
    shortage: rows.length < wanted ? { placed: rows.length, minutes, alternative } : null,
  };
}

/** Contrôle déplacé : les séances faites restent, les autres sont replacées avant sa nouvelle date. */
export function adapt(p: {
  rows: SessionRow[];
  exam: Exam;
  availability: RevisionAvailability;
  now: number;
}): Arrangement {
  const open = p.rows.filter((r) => !isDone(r));
  const arranged = arrange({
    ...p,
    rows: p.rows.filter(isDone),
    count: p.rows.length,
    minutes: open[0]?.minutes,
  });
  return {
    ...arranged,
    // Même séance, autre heure : son événement Google Agenda est déplacé, pas recréé.
    rows: arranged.rows.map((row) => {
      const before = isDone(row) ? undefined : open.shift();
      return before
        ? { ...row, key: before.key, task: before.task, objective: before.objective }
        : row;
    }),
  };
}

/** Motif de refus de la séance, ou `null`. Une séance laissée telle quelle n'est pas revérifiée. */
export function rowProblem(
  row: SessionRow,
  p: {
    rows: SessionRow[];
    exam: Exam;
    /** Jour du contrôle enregistré avec le plan. */
    planDate?: string;
    availability: RevisionAvailability;
    now: number;
  },
): string | null {
  if (isDone(row)) return null;
  const tz = p.availability.timezone;
  const slot = rowSlot(row, tz);
  if (!slot) return 'Choisissez un jour et une heure.';
  const unchanged =
    row.task &&
    p.planDate === p.exam.date &&
    Date.parse(row.task.scheduledStart!) === Date.parse(slot.start) &&
    Date.parse(row.task.scheduledEnd!) === Date.parse(slot.end);
  if (unchanged) return null;
  return revisionSessionProblem(slot, {
    examDate: p.exam.date,
    timezone: tz,
    busy: p.availability.busy,
    others: p.rows.filter((r) => r !== row && !isDone(r)).flatMap((r) => rowSlot(r, tz) ?? []),
    now: p.now,
  });
}
