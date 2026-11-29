import type { EdGradeInfo, EdSkill as EdSkillInfo } from '@panel/shared';

/**
 * Adaptateur : nos notes (liste plate issue de /api/ecoledirecte/grades) → forme du JSON brut
 * d'École Directe (`periodes` / `notes` / `parametrage`) attendue par le tri d'Ecole Directe Plus
 * (`sortGrades`, src/App.jsx d'EDP). Ainsi, les composants et les calculs d'EDP sont repris tels quels.
 */

/** Clé du compte « actif » côté EDP (un seul compte ici). */
export const EDP_ACCOUNT = 0;

/** Code de l'unique période : l'année scolaire, les périodes ne sont pas encore importées. */
export const EDP_PERIOD_CODE = 'ANNEE';

export interface EdRawDiscipline {
  id: number;
  codeMatiere: string;
  codeSousMatiere: string;
  discipline: string;
  groupeMatiere: boolean;
  sousMatiere: boolean;
  coef: number;
  effectif: string;
  rang: string;
  moyenneClasse: string;
  moyenneMin: string;
  moyenneMax: string;
  professeurs: unknown[];
  appreciations: unknown[];
}

export interface EdRawNote {
  id: string;
  codePeriode: string;
  codeMatiere: string;
  codeSousMatiere: string;
  libelleMatiere: string;
  devoir: string;
  typeDevoir: string;
  date: string;
  dateSaisie: string;
  coef: string;
  noteSur: string;
  valeur: string;
  minClasse: string;
  maxClasse: string;
  moyenneClasse: string;
  nonSignificatif: boolean;
  uncSujet: string;
  uncCorrige: string;
  elementsProgramme: unknown[];
}

export interface EdRawGrades {
  periodes: Array<{
    codePeriode: string;
    periode: string;
    dateDebut: string;
    dateFin: string;
    examenBlanc: boolean;
    ensembleMatieres: {
      nomPP: string;
      appreciationPP: string;
      moyenneClasse: string;
      disciplines: EdRawDiscipline[];
    };
  }>;
  notes: EdRawNote[];
  parametrage: {
    moyenneMin: boolean;
    moyenneMax: boolean;
    coefficientNote: boolean;
    moyenneRang: boolean;
  };
}

/** Code stable d'une matière (sans accents) : sert de clé de regroupement. */
export function subjectCode(subject: string): string {
  return subject
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

/**
 * Note brute : « Abs », « Disp », « NE »… si la valeur est absente. Une évaluation de compétence (compétences
 * présentes) garde une valeur vide : EDP l'affiche alors comme « Comp » (puis en pastilles, voir SkillDots).
 */
function rawValue(value: string | null, skills: EdSkillInfo[] = []): string {
  if (skills.length > 0) return '';
  return value === null || value.trim() === '' ? 'NE' : value;
}

/** Compétences au format « elementsProgramme » d'École Directe (valeur 1 à 4, vide = non évaluée). */
function rawSkills(skills: EdSkillInfo[] = []): unknown[] {
  return skills.map((s) => ({
    idElemProg: s.id,
    idCompetence: s.id,
    libelleCompetence: s.name,
    descriptif: '',
    valeur: s.level === null ? '' : String(s.level),
  }));
}

export function toEdRaw(list: EdGradeInfo[]): EdRawGrades {
  const subjects = [...new Set(list.map((g) => g.subject))].sort((a, b) =>
    a.localeCompare(b, 'fr'),
  );
  const disciplines: EdRawDiscipline[] = subjects.map((subject, id) => ({
    id,
    codeMatiere: subjectCode(subject),
    codeSousMatiere: '',
    discipline: subject,
    groupeMatiere: false,
    sousMatiere: false,
    // Poids de la matière : 1 (notre API ne fournit pas le coefficient par matière).
    coef: 1,
    effectif: '',
    rang: '',
    moyenneClasse: '',
    moyenneMin: '',
    moyenneMax: '',
    professeurs: [],
    appreciations: [],
  }));

  const dates = list
    .map((g) => g.date)
    .filter((d): d is string => !!d)
    .sort();
  const today = new Date().toISOString().slice(0, 10);

  const notes: EdRawNote[] = list.map((g) => ({
    id: g.ref,
    codePeriode: EDP_PERIOD_CODE,
    codeMatiere: subjectCode(g.subject),
    codeSousMatiere: '',
    libelleMatiere: g.subject,
    devoir: g.title?.trim() || g.subject,
    typeDevoir: '',
    date: g.date ?? today,
    dateSaisie: g.date ?? today,
    coef: g.coef ?? '1',
    noteSur: g.outOf ?? '20',
    valeur: rawValue(g.value, g.skills),
    minClasse: '',
    maxClasse: '',
    moyenneClasse: g.classAvg ?? '',
    nonSignificatif: false,
    uncSujet: '',
    uncCorrige: '',
    elementsProgramme: rawSkills(g.skills),
  }));

  return {
    periodes: [
      {
        codePeriode: EDP_PERIOD_CODE,
        periode: 'Année',
        dateDebut: dates[0] ?? today,
        dateFin: dates[dates.length - 1] ?? today,
        examenBlanc: false,
        ensembleMatieres: {
          nomPP: '',
          appreciationPP: '',
          moyenneClasse: '',
          disciplines,
        },
      },
    ],
    notes,
    parametrage: {
      moyenneMin: false,
      moyenneMax: false,
      coefficientNote: true,
      moyenneRang: false,
    },
  };
}

// --- Périodes réelles ----------------------------------------------------------------------------

/** Période École Directe (trimestre, semestre…) telle que renvoyée par `/api/ecoledirecte/notes`. */
export interface EdPeriodInfo {
  code: string;
  name: string;
  start: string;
  end: string;
}

/** Périodes d'une réponse `notes.awp` (hors période annuelle et examens blancs). */
export function periodsOf(raw: { periodes?: unknown[] } | null | undefined): EdPeriodInfo[] {
  const out: EdPeriodInfo[] = [];
  for (const p of raw?.periodes ?? []) {
    const period = p as Record<string, unknown>;
    if (period.annuel === true || period.examenBlanc === true) continue;
    const code = String(period.codePeriode ?? '');
    const start = String(period.dateDebut ?? '');
    const end = String(period.dateFin ?? '');
    if (!code || !/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) continue;
    out.push({ code, name: String(period.periode ?? code), start, end });
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}

/** Période qui contient une date (AAAA-MM-JJ), sinon la plus proche avant, sinon la première. */
export function periodForDate(date: string | null, periods: EdPeriodInfo[]): EdPeriodInfo | null {
  if (periods.length === 0) return null;
  const d = (date ?? '').slice(0, 10);
  const inside = periods.find((p) => d >= p.start && d <= p.end);
  if (inside) return inside;
  const before = periods.filter((p) => p.end < d).at(-1);
  return before ?? periods[0] ?? null;
}

/**
 * Notes enregistrées (synchronisation) → JSON École Directe avec les VRAIES périodes, quand elles sont
 * connues (dernier chargement en direct) : chaque note est rattachée à la période qui contient sa date.
 * Sans périodes connues, une seule période « Année » (comportement de `toEdRaw`).
 */
export function toEdRawWithPeriods(list: EdGradeInfo[], periods: EdPeriodInfo[]): EdRawGrades {
  const base = toEdRaw(list);
  if (periods.length === 0) return base;
  const template = base.periodes[0]!;
  return {
    ...base,
    periodes: periods.map((p) => ({
      ...template,
      codePeriode: p.code,
      periode: p.name,
      dateDebut: p.start,
      dateFin: p.end,
    })),
    notes: base.notes.map((n, i) => ({
      ...n,
      codePeriode: periodForDate(list[i]?.date ?? n.date, periods)?.code ?? EDP_PERIOD_CODE,
    })),
  };
}

/**
 * Réponse en direct : les notes dont la période est inconnue (période supprimée, code vide…) sont
 * rattachées par leur date, pour que le tri d'EDP ne les perde pas.
 */
export function normalizeLiveGrades<
  T extends { periodes: unknown[]; notes: Record<string, unknown>[] },
>(raw: T): T {
  const periods = periodsOf(raw);
  const known = new Set(
    raw.periodes.map((p) => String((p as Record<string, unknown>).codePeriode ?? '')),
  );
  return {
    ...raw,
    notes: raw.notes.map((n) =>
      known.has(String(n.codePeriode ?? ''))
        ? n
        : {
            ...n,
            codePeriode:
              periodForDate(String(n.date ?? ''), periods)?.code ?? String(n.codePeriode ?? ''),
          },
    ),
  };
}
