import type { EdGradeInfo } from '@panel/shared';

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

/** Note brute : « Abs », « Disp », « NE »… si la valeur est absente (jamais une note vide). */
function rawValue(value: string | null): string {
  return value === null || value.trim() === '' ? 'NE' : value;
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
    valeur: rawValue(g.value),
    minClasse: '',
    maxClasse: '',
    moyenneClasse: g.classAvg ?? '',
    nonSignificatif: false,
    uncSujet: '',
    uncCorrige: '',
    elementsProgramme: [],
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
