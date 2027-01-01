/** Énoncé du contrôle, lu dans le Cahier de textes quand on demande des objectifs à l'IA reliée. */
import {
  keylessObjectives,
  readKeylessObjectives,
  REVISION_STATEMENT_MAX,
  type RevisionObjectivesInput,
} from '@panel/shared';
import { edData } from '../../edp/data';
import type { LinkedHomework } from '../../edp/EdpProvider';
import { askKeyless, KeylessError, keylessTurn } from '../ai/keyless';
import { decodeBase64 } from '../../vendor/edp/utils/utils';

/** Texte d'un contenu HTML, un paragraphe par ligne, tronqué à ce que l'API accepte. */
export function statementText(html: string): string {
  const { body } = new DOMParser().parseFromString(
    html.replace(/<(br|\/p|\/div|\/li|\/tr)\b[^>]*>/gi, '\n$&'),
    'text/html',
  );
  for (const el of body.querySelectorAll('style, script')) el.remove();
  return (body.textContent ?? '')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim()
    .slice(0, REVISION_STATEMENT_MAX);
}

/** Énoncé du contrôle ; vide s'il n'est plus dans le Cahier de textes. */
export async function examStatement(exam: LinkedHomework): Promise<string> {
  const id = Number(exam.ref.split(':').at(-1));
  const { matieres } = await edData.homeworkDay(exam.date);
  const homework = matieres.find((m) => m.id === id)?.aFaire as { contenu?: string } | undefined;
  return statementText(decodeBase64(homework?.contenu ?? ''));
}

/** Objectifs demandés à l'IA sans clé par le navigateur : un par séance, dans le même ordre. */
export async function proposeKeyless(input: RevisionObjectivesInput): Promise<(string | null)[]> {
  await keylessTurn();
  const answer = await askKeyless(keylessObjectives(input));
  const objectives = readKeylessObjectives(answer, input.sessions.length);
  if (!objectives) throw new KeylessError('bad_output');
  return objectives;
}
