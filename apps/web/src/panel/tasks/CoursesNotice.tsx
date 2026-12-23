/**
 * Avertissement affiché avec les créneaux libres quand l'emploi du temps manque ou date (`CoursesIssue`) :
 * message d'avertissement d'EDP (`WarningMessage`).
 */
import type { CoursesIssue } from '@panel/shared';
import { WarningMessage } from '../../edp/components';
import { SCHOOL_NAMES } from '../../edp/data';
import { fmtDayShort } from '../../format';

function coursesIssueText(issue: CoursesIssue, tz: string): string {
  const school = SCHOOL_NAMES[issue.school];
  switch (issue.reason) {
    case 'reauth':
      return `Vos cours ne sont pas pris en compte : votre session ${school} a expiré.`;
    case 'student':
      return 'Vos cours ne sont pas pris en compte : choisissez l’élève dans les paramètres.';
    case 'partial':
      return `Vos cours ne sont pas tous pris en compte : ${school} ne répond pas.`;
    case 'outdated':
      return `Créneaux calculés avec l’emploi du temps du ${fmtDayShort(issue.fetchedAt!, tz)} : ${school} ne répond pas.`;
    default:
      return `Vos cours ne sont pas pris en compte : ${school} ne répond pas.`;
  }
}

export function CoursesNotice({
  issue,
  tz,
}: {
  issue: CoursesIssue | null | undefined;
  tz: string;
}) {
  if (!issue) return null;
  return <WarningMessage condition>{coursesIssueText(issue, tz)}</WarningMessage>;
}
