/** Destinataires de la messagerie École Directe : recherche et expéditeur d'un message reçu. */
import type { EdRecipient } from '@panel/shared';

export const recipientKey = (r: Pick<EdRecipient, 'type' | 'id'>): string => `${r.type}-${r.id}`;

const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/** Recherche sans tenir compte des accents ni des majuscules, dans le nom et la matière. */
export function filterRecipients(recipients: EdRecipient[], search: string): EdRecipient[] {
  const query = normalize(search.trim());
  return recipients.filter((r) => normalize(`${r.name} ${r.detail ?? ''}`).includes(query));
}

/** Contact correspondant à l'expéditeur : même identifiant et même catégorie (`role`), sinon aucun. */
export function findSender(
  recipients: EdRecipient[],
  from: { id?: number; role?: string },
): EdRecipient | undefined {
  return recipients.find((r) => r.id === from.id && r.type === from.role);
}
