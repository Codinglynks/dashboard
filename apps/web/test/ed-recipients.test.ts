import { describe, expect, it } from 'vitest';
import type { EdRecipient } from '@panel/shared';
import { filterRecipients, findSender } from '../src/edp/recipients';

const list: EdRecipient[] = [
  { type: 'P', id: 1, name: 'M. Lefèvre', detail: 'Histoire-géographie' },
  { type: 'A', id: 1, name: 'Vie scolaire', detail: null },
];

describe('destinataires École Directe', () => {
  it('recherche dans le nom et la matière, sans accents ni majuscules', () => {
    expect(filterRecipients(list, 'LEFEVRE')).toEqual([list[0]]);
    expect(filterRecipients(list, 'geo')).toEqual([list[0]]);
    expect(filterRecipients(list, ' ')).toEqual(list);
  });

  it('ne confond pas un enseignant et un personnel de même identifiant', () => {
    expect(findSender(list, { id: 1, role: 'A' })).toBe(list[1]);
    expect(findSender(list, { id: 1, role: 'F' })).toBeUndefined();
  });
});
