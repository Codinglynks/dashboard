import { describe, expect, it } from 'vitest';
import { parsePronoteQr, pronoteUrlSchema } from '../src/pronote';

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

describe('QR code de l’application mobile', () => {
  const hex = '0123456789ABCDEF0123456789ABCDEF';
  const qr = (page: string, more: object = {}) =>
    JSON.stringify({
      avecPageConnexion: false,
      jeton: hex,
      login: hex,
      url: `https://0000000a.index-education.net/pronote/${page}`,
      ...more,
    });

  it('lit l’espace, le type de compte et les données chiffrées', () => {
    expect(parsePronoteQr(qr('mobile.eleve.html'))).toEqual({
      url: 'https://0000000a.index-education.net/pronote',
      kind: 'student',
      login: hex,
      jeton: hex,
    });
    expect(parsePronoteQr(qr('mobile.parent.html'))?.kind).toBe('parent');
  });

  it('refuse les autres QR codes', () => {
    for (const text of [
      'https://exemple.fr',
      '{}',
      'null',
      qr('mobile.professeur.html'),
      qr('mobile.eleve.html', { jeton: 'zz' }),
      qr('mobile.eleve.html', { url: 'http://exemple.fr/mobile.eleve.html' }),
    ])
      expect(parsePronoteQr(text)).toBeNull();
  });
});
