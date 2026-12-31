/**
 * Analyse des mails à répondre par l'IA sans clé. L'API prépare les requêtes et vérifie les réponses par groupes, pour
 * être appelée le moins possible.
 */
import type { KeylessAnswers, KeylessMailsResponse, MailboxResponse } from '@panel/shared';
import { api } from '../../api';
import { askKeyless, KeylessError, keylessTurn } from '../ai/keyless';

/**
 * Analyse les mails suivants ; `null` s'il n'y en a plus. Si la page est quittée, les avis déjà obtenus sont
 * enregistrés et les autres mails attendront.
 */
export async function analyzeNextMails(signal: AbortSignal): Promise<MailboxResponse | null> {
  if (!(await keylessTurn(signal))) return null;
  const { mails } = await api.post<KeylessMailsResponse>('/api/gmail/replies/keyless');
  if (mails.length === 0) return null;
  const result: KeylessAnswers = { answers: [] };
  for (const [i, { id, messages }] of mails.entries()) {
    if (i > 0 && !(await keylessTurn(signal))) break;
    try {
      result.answers.push({ id, answer: await askKeyless(messages) });
    } catch (err) {
      const code = err instanceof KeylessError ? err.code : 'unavailable';
      if (code !== 'bad_output') {
        result.error = code;
        break;
      }
      // Réponse illisible : l'API garde les règles pour ce mail.
      result.answers.push({ id });
    }
  }
  return api.post<MailboxResponse>('/api/gmail/replies/keyless/answers', result);
}
