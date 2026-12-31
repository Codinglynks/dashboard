#!/usr/bin/env node
/**
 * Calcule, avec le code du site, les résultats que le portage Kotlin (`domain/`) doit retrouver : moyennes et séries
 * d'Ecole Directe Plus, objectifs, répartition des révisions. À relancer quand ce code change :
 *   node apps/android/scripts/golden.mjs
 */
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const resources = join(root, 'apps/android/android/app/src/test/resources');
const { build } = createRequire(createRequire(join(root, 'apps/web/package.json')).resolve('vite'))(
  'esbuild',
);

const directory = mkdtempSync(join(tmpdir(), 'panel-golden-'));
const bundle = join(directory, 'logic.mjs');
await build({
  stdin: {
    contents: `
      export { createGradesStore } from './apps/web/src/vendor/edp/gradesStore.js';
      export { calcAverage } from './apps/web/src/vendor/edp/utils/gradesTools.js';
      export { planGoal } from './apps/web/src/edp/grade-goals.ts';
      export { proposeRevision, revisionTargets } from './packages/shared/src/revision-planner.ts';
      export { keylessObjectives, readKeylessObjectives } from './packages/shared/src/revision.ts';
    `,
    resolveDir: root,
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: bundle,
});
const logic = await import(pathToFileURL(bundle));
rmSync(directory, { recursive: true });

// Tirage répétable : le fichier ne change que si le code change.
let seed = 20260901;
const random = () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};
const int = (min, max) => min + Math.floor(random() * (max - min + 1));
const pick = (list) => list[int(0, list.length - 1)];
const number = (value) => (typeof value === 'number' && !Number.isNaN(value) ? value : null);

// --- Notes ---

function randomGrades() {
  const subjects = [
    { codeMatiere: 'SCI', codeSousMatiere: '', discipline: 'Sciences', groupeMatiere: true },
    { codeMatiere: 'MATHS', codeSousMatiere: '', discipline: 'MATHEMATIQUES' },
    { codeMatiere: 'PH-CH', codeSousMatiere: '', discipline: 'PHYSIQUE-CHIMIE' },
    { codeMatiere: 'LET', codeSousMatiere: '', discipline: 'Lettres', groupeMatiere: true },
    { codeMatiere: 'FRANC', codeSousMatiere: '', discipline: 'FRANCAIS' },
    { codeMatiere: 'FRANC', codeSousMatiere: 'ECRIT', discipline: 'ECRIT', sousMatiere: true },
    { codeMatiere: 'FRANC', codeSousMatiere: 'ORAL', discipline: 'ORAL', sousMatiere: true },
    { codeMatiere: 'EPS', codeSousMatiere: '', discipline: 'ED.PHYSIQUE & SPORT.' },
  ].map((s, id) => ({
    groupeMatiere: false,
    sousMatiere: false,
    coef: int(1, 5),
    effectif: '30',
    rang: '',
    moyenneClasse: '',
    moyenneMin: '',
    moyenneMax: '',
    professeurs: [],
    appreciations: [],
    id,
    ...s,
  }));
  const period = (codePeriode, periode, dateDebut, dateFin, examenBlanc = false) => ({
    codePeriode,
    periode,
    dateDebut,
    dateFin,
    examenBlanc,
    ensembleMatieres: {
      nomPP: 'M. Robert',
      appreciationPP: '',
      moyenneClasse: '',
      disciplines: subjects,
    },
  });
  const graded = subjects.filter(
    (s) => !s.groupeMatiere && !(s.codeMatiere === 'FRANC' && !s.sousMatiere),
  );
  const notes = Array.from({ length: int(4, 40) }, (_, i) => {
    const subject = pick(graded);
    const noteSur = pick([20, 20, 20, 10, 40, 5]);
    const valeur = pick([null, null, null, null, null, 'Abs', 'Disp', 'NE', 'EA', '']);
    const month = int(9, 12);
    const date = `2026-${String(month).padStart(2, '0')}-${String(int(1, 28)).padStart(2, '0')}`;
    const decimal = (max) => String(int(0, max * 4) / 4).replace('.', ',');
    return {
      id: 1000 + i,
      devoir: `Devoir ${i}`,
      codePeriode: pick(['A001', 'A001', 'A002', 'A001X01']),
      codeMatiere: subject.codeMatiere,
      codeSousMatiere: subject.codeSousMatiere,
      libelleMatiere: subject.discipline,
      typeDevoir: '',
      commentaire: '',
      uncSujet: '',
      uncCorrige: '',
      coef: String(pick([0, 0.5, 1, 1, 2, 3])),
      noteSur: String(noteSur),
      valeur: valeur ?? decimal(noteSur),
      nonSignificatif: random() < 0.15,
      date,
      dateSaisie: date,
      moyenneClasse: random() < 0.2 ? '' : decimal(noteSur),
      minClasse: '',
      maxClasse: random() < 0.3 ? decimal(noteSur) : '',
      elementsProgramme: [],
    };
  });
  return {
    periodes: [
      period('A001', '1er Trimestre', '2026-09-01', '2026-11-30'),
      period('A001X01', 'Examen blanc', '2026-10-01', '2026-10-31', true),
      period('A002', '2ème Trimestre', '2026-12-01', '2027-03-06'),
    ],
    notes,
    parametrage: { moyenneMin: true, moyenneMax: true, coefficientNote: true, moyenneRang: false },
  };
}

function sorted(raw, excluded) {
  globalThis.localStorage = {
    getItem: () => JSON.stringify(Object.fromEntries(excluded.map((key) => [key, true]))),
    setItem: () => undefined,
  };
  const data = {};
  logic
    .createGradesStore(
      (key) => data[key],
      (key, value) => (data[key] = value),
    )
    .sortGrades([structuredClone(raw)], 0);
  return {
    badges: data.totalBadges,
    periods: Object.values(data.sortedGrades).map((p) => ({
      code: p.code,
      generalAverage: number(p.generalAverage),
      classGeneralAverage: number(p.classGeneralAverage),
      streak: p.streak,
      maxStreak: p.maxStreak,
      history: data.generalAverageHistory[p.code].generalAverages.map(number),
      subjects: Object.values(p.subjects).map((s) => ({
        code: s.code,
        name: s.name,
        average: number(s.average),
        classAverage: number(s.classAverage),
        streak: s.streak,
        grades: s.grades.map((g) => ({
          id: g.id,
          value: number(g.value),
          streak: g.upTheStreak === true ? 'KEPT' : g.upTheStreak ? 'BROKEN' : 'NONE',
          badges: g.badges,
        })),
      })),
    })),
  };
}

const fixtures = JSON.parse(readFileSync(join(resources, 'fixtures.json'), 'utf8'));
const recorded = fixtures.responses['GET /api/ecoledirecte/notes'].body;
const grades = [
  { raw: recorded, excluded: [] },
  { raw: recorded, excluded: ['A001:MATHS'] },
  ...Array.from({ length: 10 }, () => ({
    raw: randomGrades(),
    excluded: random() < 0.4 ? ['A001:MATHS', 'A002:EPS'] : [],
  })),
].map((input) => ({ ...input, expected: sorted(input.raw, input.excluded) }));

// --- Objectifs ---

const goals = Array.from({ length: 120 }, () => {
  const list = Array.from({ length: int(0, 8) }, () => {
    const scale = pick([20, 20, 10, 40]);
    return {
      value: int(0, scale * 4) / 4,
      scale,
      coef: pick([0.5, 1, 1, 2, 3]),
      isSignificant: random() > 0.1,
    };
  });
  const goal = {
    target: int(8, 40) / 2,
    coef: pick([0.5, 1, 2, 3]),
    tests: pick([undefined, undefined, 1, 3]),
  };
  const maxGrade = pick([15, 18, 20]);
  const { status, value, tests } = logic.planGoal(list, goal, 20, maxGrade);
  return { grades: list, ...goal, maxGrade, expected: { status, value, tests } };
});

// --- Révisions ---

const MINUTE = 60_000;
const iso = (ms) => new Date(ms).toISOString();
const revisions = Array.from({ length: 50 }, () => {
  // De part et d'autre du changement d'heure du 25 octobre 2026.
  const now = Date.UTC(2026, 9, int(8, 24), int(5, 19), int(0, 59));
  const daysLeft = int(0, 18);
  const examDate = iso(now + daysLeft * 86400_000).slice(0, 10);
  const slots = [];
  const busy = [];
  for (let d = 0; d <= daysLeft; d++) {
    const midnight = Date.parse(`${iso(now + d * 86400_000).slice(0, 10)}T00:00:00Z`);
    if (random() < 0.6) {
      const start = midnight + int(6, 13) * 60 * MINUTE;
      busy.push({
        start: iso(start),
        end: iso(start + int(1, 4) * 60 * MINUTE),
        kind: pick(['course', 'course', 'event']),
        label: 'X',
      });
    }
    let at = midnight + int(8, 15) * 60 * MINUTE + int(0, 11) * 5 * MINUTE;
    for (let i = int(0, 3); i > 0; i--) {
      const end = at + int(3, 40) * 5 * MINUTE;
      if (end > midnight + 20 * 60 * MINUTE) break;
      slots.push({ start: iso(at), end: iso(end) });
      at = end + int(3, 20) * 5 * MINUTE;
    }
  }
  const availability = {
    timezone: 'Europe/Paris',
    slots,
    busy,
    coursesIssue: null,
    aiLinked: false,
  };
  const keptStart = now + int(1, Math.max(1, daysLeft)) * 86400_000;
  const kept = random() < 0.3 ? [{ start: iso(keptStart), end: iso(keptStart + 45 * MINUTE) }] : [];
  const request = {
    examDate,
    availability,
    now,
    count: pick([undefined, 1, 2, 3, 4, 6]),
    minutes: pick([30, 45, 60, 90, 180]),
    kept,
  };
  return { ...request, expected: logic.proposeRevision(request) };
});
const targets = [];
for (let days = 0; days <= 20; days++)
  for (let count = 0; count <= 8; count++)
    targets.push({ days, count, expected: logic.revisionTargets(days, count) });

// --- Objectifs demandés à l'IA sans clé : même requête, même lecture de la réponse ---

const STATEMENTS = [
  '',
  'Contrôle sur le chapitre « Mouvement et interactions ».',
  'Réviser "tout" le chapitre\n\tet les exercices 12 à 18.\n'.repeat(35),
  '"\\'.repeat(1000),
  'é'.repeat(2000),
];
const keyless = STATEMENTS.map((statement, i) => {
  const input = {
    subject: i === 2 ? 'HISTOIRE-GEOGRAPHIE '.repeat(5) : 'PHYSIQUE-CHIMIE',
    statement,
    sessions: Array.from({ length: i + 1 }, (_, n) => ({ daysBefore: 9 - n, minutes: 45 })),
  };
  return { ...input, expected: logic.keylessObjectives(input) };
});
const keylessAnswers = [
  null,
  {},
  { objectives: 'texte' },
  { objectives: [] },
  { objectives: ['', '  ', 3] },
  { objectives: ['  Apprendre\n le   cours. ', null, 'x'.repeat(400), 'en trop'] },
].map((answer) => ({ answer, expected: logic.readKeylessObjectives(answer, 3) }));

writeFileSync(
  join(resources, 'golden.json'),
  `${JSON.stringify({ grades, goals, revisions, targets, keyless, keylessAnswers })}\n`,
);
console.log(
  `golden.json : ${grades.length} relevés, ${goals.length} objectifs, ${revisions.length} plans`,
);
