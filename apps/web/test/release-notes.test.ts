import { describe, expect, it } from 'vitest';
import { parseNotes } from '../src/panel/releases/notes';

describe('notes de release', () => {
  it('convertit titres, listes et paragraphes', () => {
    expect(
      parseNotes(
        'Une ligne\r\nsuite\r\n\r\n## Nouveautés\n- **Un** `code`\n* [Deux](https://x.test)\n',
      ),
    ).toEqual([
      { type: 'paragraph', text: 'Une ligne suite' },
      { type: 'heading', text: 'Nouveautés' },
      { type: 'list', items: ['Un code', 'Deux'] },
    ]);
  });

  it('nettoie les notes générées par GitHub', () => {
    expect(
      parseNotes(
        "<!-- Release notes generated -->\n## What's Changed\n* Ajoute X by @bob in https://github.com/a/b/pull/1\n\n**Full Changelog**: https://github.com/a/b/compare/v1...v2",
      ),
    ).toEqual([
      { type: 'heading', text: 'Nouveautés' },
      { type: 'list', items: ['Ajoute X'] },
    ]);
  });

  it('retire les commentaires imbriqués', () => {
    expect(parseNotes('a<!-<!-- x -->- y -->b')).toEqual([{ type: 'paragraph', text: 'ab' }]);
  });

  it('accepte des notes vides', () => expect(parseNotes('')).toEqual([]));
});
