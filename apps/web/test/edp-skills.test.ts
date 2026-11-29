import { describe, expect, it } from 'vitest';
import { createElement, type FunctionComponent } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { EdGradeInfo } from '@panel/shared';
import { EDP_ACCOUNT, subjectCode, toEdRaw } from '../src/edp/adapter';
import { createGradesStore } from '../src/vendor/edp/gradesStore';
import SkillDots, { skillColor } from '../src/vendor/edp/components/app/Grades/SkillDots';

// Composant .jsx sans types : on lui donne ses props pour les tests.
const Dots = SkillDots as unknown as FunctionComponent<{
  skills?: Array<{ id: string; name: string; value: string }>;
  theme: 'light' | 'dark';
}>;

function grade(partial: Partial<EdGradeInfo> & Pick<EdGradeInfo, 'ref' | 'subject'>): EdGradeInfo {
  return {
    title: null,
    date: '2026-11-27',
    value: null,
    outOf: '20',
    coef: '1',
    classAvg: null,
    ...partial,
  };
}

const COMPETENCY = grade({
  ref: 'c1',
  subject: 'Français',
  title: 'Compétences — expression orale',
  value: '',
  skills: [
    { id: '1', name: 'Argumenter', level: 3 },
    { id: '2', name: 'Lire un texte', level: 1 },
    { id: '3', name: 'Participer', level: null },
  ],
});

describe('évaluation de compétence : données', () => {
  it('passe une valeur vide et les niveaux à la forme École Directe', () => {
    const raw = toEdRaw([COMPETENCY]);
    expect(raw.notes[0]?.valeur).toBe('');
    expect(raw.notes[0]?.elementsProgramme).toEqual([
      {
        idElemProg: '1',
        idCompetence: '1',
        libelleCompetence: 'Argumenter',
        descriptif: '',
        valeur: '3',
      },
      {
        idElemProg: '2',
        idCompetence: '2',
        libelleCompetence: 'Lire un texte',
        descriptif: '',
        valeur: '1',
      },
      {
        idElemProg: '3',
        idCompetence: '3',
        libelleCompetence: 'Participer',
        descriptif: '',
        valeur: '',
      },
    ]);
  });

  it('garde la note d’une évaluation qui porte aussi des compétences', () => {
    const raw = toEdRaw([
      grade({ ref: 'n2', subject: 'SVT', value: '14', skills: COMPETENCY.skills }),
    ]);
    expect(raw.notes[0]?.valeur).toBe('14');
    expect(raw.notes[0]?.elementsProgramme).toHaveLength(3);
  });

  it('garde « NE » pour une note sans valeur et sans compétence', () => {
    const raw = toEdRaw([grade({ ref: 'n1', subject: 'Français', value: null })]);
    expect(raw.notes[0]?.valeur).toBe('NE');
  });

  it('trie une évaluation de compétence en « Comp » avec ses niveaux, sans changer la moyenne', () => {
    const raw = toEdRaw([
      grade({ ref: 'n1', subject: 'Français', value: '12', coef: '2' }),
      COMPETENCY,
    ]);
    const data: Record<string, unknown> = {};
    const store = createGradesStore(
      (key: string) => data[key],
      (key: string, value: unknown) => {
        data[key] = value;
      },
    );
    store.sortGrades({ [EDP_ACCOUNT]: raw }, EDP_ACCOUNT);

    const sorted = data.sortedGrades as Record<
      string,
      {
        subjects: Record<
          string,
          {
            average: number;
            grades: Array<{ value: string; skill?: Array<{ name: string; value: string }> }>;
          }
        >;
      }
    >;
    const subject = sorted.ANNEE?.subjects[subjectCode('Français')];
    const comp = subject?.grades.find((g) => g.value === 'Comp');
    expect(comp?.skill).toEqual(
      [
        { id: '1', name: 'Argumenter', description: '', value: 'Atteint' },
        { id: '2', name: 'Lire un texte', description: '', value: 'Non atteint' },
        { id: '3', name: 'Participer', description: '', value: 'Non évaluée' },
      ].map(({ id, name, value }) => ({ id, name, description: '', value })),
    );
    // La seule note numérique (12) fait la moyenne : la compétence n'y entre pas.
    expect(subject?.average).toBeCloseTo(12, 2);
  });
});

describe('pastilles de compétences', () => {
  const skills = [
    { id: '1', name: 'Argumenter', value: 'Atteint' },
    { id: '2', name: 'Lire un texte', value: 'Non atteint' },
    { id: '3', name: 'Participer', value: 'Non évaluée' },
  ];

  it('rend une pastille par compétence, sans texte « Comp »', () => {
    const html = renderToStaticMarkup(createElement(Dots, { skills, theme: 'light' }));
    expect(html.match(/class="skill-dot"/g)).toHaveLength(3);
    expect(html).not.toContain('Comp');
    expect(html).not.toMatch(/>[^<]+</); // aucun texte visible dans les pastilles
  });

  it('colore chaque pastille selon son niveau, et le gris pour « Non évaluée »', () => {
    const html = renderToStaticMarkup(createElement(Dots, { skills, theme: 'light' }));
    expect(html).toContain(`background-color:${skillColor('Atteint', 'light')}`);
    expect(html).toContain(`background-color:${skillColor('Non atteint', 'light')}`);
    expect(html).toContain(`background-color:${skillColor('Non évaluée', 'light')}`);
    expect(skillColor('Atteint', 'light')).not.toBe(skillColor('Non atteint', 'light'));
  });

  it('donne des couleurs distinctes pour les quatre niveaux, en clair comme en sombre', () => {
    for (const theme of ['light', 'dark'] as const) {
      const colors = ['Non atteint', 'Partiellement atteint', 'Atteint', 'Dépassé'].map((l) =>
        skillColor(l, theme),
      );
      expect(new Set(colors).size).toBe(4);
    }
  });

  it('affiche une pastille grise, accessible, sans compétence', () => {
    const html = renderToStaticMarkup(createElement(Dots, { skills: [], theme: 'dark' }));
    expect(html.match(/class="skill-dot"/g)).toHaveLength(1);
    expect(html).toContain('aria-label="Compétences non évaluées : Non évaluée"');
    expect(html).toContain(`background-color:${skillColor('Non évaluée', 'dark')}`);
  });

  it('expose le niveau aux lecteurs d’écran', () => {
    const html = renderToStaticMarkup(createElement(Dots, { skills, theme: 'light' }));
    expect(html).toContain('aria-label="Argumenter : Atteint"');
    expect(html).toContain('role="img"');
  });
});
