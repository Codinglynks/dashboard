/**
 * Notes : composant Grades d'EDP (moyennes, simulation, graphiques, points forts, série) alimenté par
 * `/api/ecoledirecte/notes` (périodes réelles) ; repli sur les notes synchronisées si École Directe est
 * injoignable (voir EdpProvider.fetchUserGrades et adapter.ts). Objectifs de moyenne : ../grades/GradeGoals.tsx.
 */
import type { ComponentType } from 'react';
import { useEdp } from '../../edp/EdpProvider';
import VGrades from '../../vendor/edp/components/app/Grades/Grades';
import { useIntegrations } from '../AppShell';
import { GradeGoalsProvider } from '../grades/GradeGoals';
import { EdNotLinked } from './EdNotLinked';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Grades = VGrades as ComponentType<any>;

export function GradesPage() {
  const edp = useEdp();
  const { ed } = useIntegrations();
  if (!ed?.linked) return <EdNotLinked page="grades" title="Notes" />;
  return (
    <GradeGoalsProvider>
      <Grades
        grades={edp.grades}
        fetchUserGrades={edp.fetchUserGrades}
        activeAccount={edp.activeAccount}
        isLoggedIn={edp.isLoggedIn}
        useUserData={edp.useUserData}
        sortGrades={edp.sortGrades}
        isTabletLayout={edp.isTabletLayout}
      />
    </GradeGoalsProvider>
  );
}
