/*
 * Page Notes : markup et classes repris du composant Grades d'Ecole Directe Plus
 * (src/components/app/Grades/Results.jsx et Grade.jsx, MIT, Copyright (c) 2024 Magic-Fish ;
 * styles dans vendor/edp/Grades.css). Les calculs viennent de ../grades.
 */
import { useMemo } from 'react';
import type { EdGradeInfo } from '@panel/shared';
import { api } from '../api';
import { computeAverages, toneOf, type GradeTone } from '../grades';
import { Card, Empty, ErrorBox, Spinner, useLoad } from '../ui';

interface GradesResponse {
  grades: EdGradeInfo[];
}

/** Libellés de la légende EDP (échelle sur 20). */
const TONE_LABEL: Record<GradeTone, string> = {
  'very-good': 'Très bien (≥ 15)',
  good: 'Bien (≥ 13)',
  average: 'Moyen (≥ 10)',
  bad: 'Fragile (≥ 8)',
  'very-bad': 'Insuffisant (< 8)',
};

/** Virgule française, deux décimales maximum. */
const fr = (n: number) =>
  n
    .toFixed(2)
    .replace(/\.?0+$/, '')
    .replace('.', ',');

export function Notes() {
  const grades = useLoad(() => api.get<GradesResponse>('/api/ecoledirecte/grades'));
  const { subjects, general } = useMemo(
    () => computeAverages(grades.data?.grades ?? []),
    [grades.data],
  );

  if (grades.loading && !grades.data)
    return (
      <div className="page">
        <Spinner />
      </div>
    );
  if (grades.error)
    return (
      <div className="page">
        <ErrorBox error={grades.error} onRetry={() => void grades.reload()} />
      </div>
    );

  const list = grades.data?.grades ?? [];

  return (
    <div className="page" id="grades">
      <div className="page-head">
        <h1>Notes</h1>
        <span className="sub">
          {list.length} évaluation{list.length > 1 ? 's' : ''}
        </span>
      </div>

      {list.length === 0 ? (
        <Card>
          <Empty>
            Aucune note pour le moment. Rattachez École Directe dans les réglages puis lancez une
            synchronisation.
          </Empty>
        </Card>
      ) : (
        <>
          <Card title="Moyenne générale">
            <div className="general-average">
              {general === null ? (
                <span className="empty">Pas encore de moyenne calculable</span>
              ) : (
                <>
                  <span className={`general-value ${toneOf(general)}`}>{fr(general)}</span>
                  <span className="general-label">/ 20 · {TONE_LABEL[toneOf(general)]}</span>
                </>
              )}
            </div>
          </Card>

          <Card title="Résultats">
            <div className="results-legend">
              <span>
                <span className="very-good">15</span> {TONE_LABEL['very-good']}
              </span>
              <span>
                <span className="good">13</span> {TONE_LABEL.good}
              </span>
              <span>
                <span className="average">10</span> {TONE_LABEL.average}
              </span>
              <span>
                <span className="bad">8</span> {TONE_LABEL.bad}
              </span>
              <span>
                <span className="very-bad">5</span> {TONE_LABEL['very-bad']}
              </span>
            </div>
            <div className="table-wrap">
              <table className="grades-table">
                <colgroup>
                  <col className="subjects-col" />
                  <col className="moyennes-col" />
                  <col className="grades-col" />
                </colgroup>
                <thead>
                  <tr>
                    <th id="subject-head">MATIÈRES</th>
                    <th id="moyenne-head">MOYENNES</th>
                    <th id="grades-head">ÉVALUATIONS</th>
                  </tr>
                </thead>
                <tbody>
                  {subjects.map((s) => (
                    <tr key={s.subject} className="subject-row">
                      <th className="head-cell">
                        <div className="head-name">{s.subject}</div>
                      </th>
                      <td className="moyenne-cell">
                        {s.average === null ? (
                          <span className="empty">–</span>
                        ) : (
                          <span className={toneOf(s.average)}>{fr(s.average)}</span>
                        )}
                      </td>
                      <td className="grades-cell">
                        <div className="grades-values">
                          {s.grades.map(({ grade: g, score }) =>
                            score === null ? (
                              <span key={g.ref} className="badge" title={g.title ?? undefined}>
                                {g.value ?? '—'}
                              </span>
                            ) : (
                              <span
                                key={g.ref}
                                className={toneOf(score)}
                                title={`${g.title ?? s.subject} · ${g.date ?? ''} · coef. ${g.coef ?? 1}`}
                              >
                                {g.value}/{g.outOf}
                              </span>
                            ),
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title="Moyennes par matière">
            <div className="subject-bars" role="list">
              {subjects.map((s, i) => {
                const avg = s.average;
                const tone = avg === null ? 'average' : toneOf(avg);
                return (
                  <div
                    key={s.subject}
                    className="subject-bar"
                    role="listitem"
                    style={{ animationDelay: `${i * 0.05}s` }}
                  >
                    <span className="subject-bar-value">{avg === null ? '–' : fr(avg)}</span>
                    <div className="subject-bar-track">
                      <div
                        className={`subject-bar-fill grade-fill-${tone}`}
                        style={{ height: `${avg === null ? 0 : Math.max(4, (avg / 20) * 100)}%` }}
                      />
                    </div>
                    <span className="subject-bar-name" title={s.subject}>
                      {s.subject}
                    </span>
                  </div>
                );
              })}
            </div>
          </Card>
          <p className="empty">
            Chaque note est ramenée sur 20 puis pondérée par son coefficient. La moyenne générale
            est la moyenne des moyennes par matière.
          </p>
        </>
      )}
    </div>
  );
}
