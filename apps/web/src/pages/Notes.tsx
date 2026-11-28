/*
 * Page Notes : composant Grades d'Ecole Directe Plus (vendor/edp/components/app/Grades, MIT,
 * Copyright (c) 2024 Magic-Fish), alimenté par nos notes via l'adaptateur edp/adapter.ts.
 */
import { useEffect, useMemo } from 'react';
import type { EdGradeInfo } from '@panel/shared';
import { api } from '../api';
import { EDP_ACCOUNT, toEdRaw } from '../edp/adapter';
import { EdpProvider, useEdp } from '../edp/EdpProvider';
import Grades from '../vendor/edp/components/app/Grades/Grades';
import { Card, Empty, ErrorBox, Spinner, useLoad } from '../ui';

interface GradesResponse {
  grades: EdGradeInfo[];
}

export function Notes() {
  return (
    <EdpProvider>
      <NotesView />
    </EdpProvider>
  );
}

function NotesView() {
  const edp = useEdp();
  const grades = useLoad(() => api.get<GradesResponse>('/api/ecoledirecte/grades'));
  const list = grades.data?.grades ?? [];

  // Format « JSON ED » attendu par le composant EDP, recalculé quand les notes changent.
  const raw = useMemo(
    () => (grades.data ? { [EDP_ACCOUNT]: toEdRaw(list) } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [grades.data],
  );
  const { sortGrades } = edp;
  useEffect(() => {
    if (raw) sortGrades(raw, EDP_ACCOUNT);
  }, [raw, sortGrades]);

  const sortedGrades = edp.useUserData('sortedGrades').get();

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

  if (list.length === 0)
    return (
      <div className="page">
        <Card>
          <Empty>
            Aucune note pour le moment. Rattachez École Directe dans les réglages puis lancez une
            synchronisation.
          </Empty>
        </Card>
      </div>
    );

  if (!sortedGrades || !raw) return <Spinner />;

  return (
    <div className="page">
      <Grades
        grades={raw}
        fetchUserGrades={() => undefined}
        activeAccount={EDP_ACCOUNT}
        isLoggedIn={edp.isLoggedIn}
        useUserData={edp.useUserData}
        sortGrades={sortGrades}
        isTabletLayout={edp.isTabletLayout}
      />
    </div>
  );
}
