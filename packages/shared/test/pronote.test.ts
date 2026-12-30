import { describe, expect, it } from 'vitest';
import { pronoteUrlSchema } from '../src/pronote';

describe('adresse de l’espace Pronote', () => {
  it.each([
    ['0000000a.index-education.net', 'https://0000000a.index-education.net/pronote'],
    ['https://0000000a.index-education.net/', 'https://0000000a.index-education.net/pronote'],
    [
      'https://0000000a.index-education.net/eleve.html',
      'https://0000000a.index-education.net/pronote',
    ],
    [
      'https://0000000a.index-education.net/pronote/eleve.html?login=true',
      'https://0000000a.index-education.net/pronote',
    ],
    // Hébergé par l'établissement : l'espace peut être à la racine.
    ['https://pronote.lycee.fr/', 'https://pronote.lycee.fr'],
  ])('%s', (saisie, attendu) => {
    expect(pronoteUrlSchema.parse(saisie)).toBe(attendu);
  });
});
