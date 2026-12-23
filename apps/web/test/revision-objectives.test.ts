// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { statementText } from '../src/panel/revision/objectives';

describe('énoncé transmis à l’IA', () => {
  it('ne garde que le texte, un paragraphe par ligne', () => {
    expect(
      statementText(
        '<p>Contr&ocirc;le&nbsp;: chapitre&nbsp;3</p><style>p{}</style><ul><li>vecteurs</li><li>droites &lt; plans</li></ul>fin<br>suite',
      ),
    ).toBe('Contrôle : chapitre 3\nvecteurs\ndroites < plans\nfin\nsuite');
  });

  it('vide ou trop long', () => {
    expect(statementText('')).toBe('');
    expect(statementText('<p> </p>')).toBe('');
    expect(statementText('a'.repeat(5000))).toHaveLength(2000);
  });
});
