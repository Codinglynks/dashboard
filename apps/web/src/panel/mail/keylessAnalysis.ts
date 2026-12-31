/** Analyse des mails à répondre par l'IA sans clé : l'API prépare la requête et vérifie la réponse. */
import type { KeylessMailResponse, MailboxResponse } from '@panel/shared';
import { api } from '../../api';
import { askKeyless, KeylessError, keylessTurn } from '../ai/keyless';

/** Analyse le mail suivant ; `null` s'il n'y en a plus, ou si la page est quittée avant son tour. */
export async function analyzeNextMail(signal: AbortSignal): Promise<MailboxResponse | null> {
  if (!(await keylessTurn(signal))) return null;
  const { mail } = await api.post<KeylessMailResponse>('/api/gmail/replies/keyless');
  if (!mail) return null;
  let result: { answer?: unknown; error?: 'quota' | 'unavailable' };
  try {
    result = { answer: await askKeyless(mail.messages) };
  } catch (err) {
    const code = err instanceof KeylessError ? err.code : 'unavailable';
    // Réponse illisible : l'API garde les règles pour ce mail et passe au suivant.
    result = code === 'bad_output' ? {} : { error: code };
  }
  return api.post<MailboxResponse>('/api/gmail/replies/keyless/answer', { id: mail.id, ...result });
}
