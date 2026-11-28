import { describe, expect, it } from 'vitest';
import { buildHomework, formBody, homeworkDays, loginPayload, normalizeGrades } from '../src';

/** Ce que reçoit École Directe : on décode le corps de formulaire comme le ferait son serveur. */
function serverSees(identifiant: string, password: string) {
  const body = formBody(loginPayload(identifiant, password));
  const data = new URLSearchParams(body).get('data')!;
  return JSON.parse(data) as { identifiant: string; motdepasse: string };
}

describe('connexion École Directe : forme du message', () => {
  it.each([
    'simple123',
    'Mot2Passe&Ed%1',
    'a+b=c d',
    'é à ü ñ €',
    'p%26ss%20word',
    'x"y\\z/\'<>#?',
    '100%',
  ])('le serveur reçoit le mot de passe tel que saisi : %s', (password) => {
    expect(serverSees('camille.d', password).motdepasse).toBe(password);
  });

  it("ne double-encode jamais l'identifiant ni le mot de passe", () => {
    const body = formBody(loginPayload('c.d', 'a&b'));
    expect(body.startsWith('data=')).toBe(true);
    expect(body).not.toContain('%2526'); // « & » ne doit pas être encodé deux fois
    expect(serverSees('c.d', 'a&b')).toMatchObject({ identifiant: 'c.d', motdepasse: 'a&b' });
  });
});

describe('normalisation des réponses', () => {
  it('construit les devoirs avec le détail du jour', () => {
    const days = homeworkDays({
      '2099-12-02': [{ matiere: 'FRANCAIS', idDevoir: 2, effectue: true }],
      '2099-12-01': [
        { matiere: 'MATHS', idDevoir: 1, effectue: false },
        { matiere: 'X', idDevoir: 3, aFaire: false },
      ],
    });
    expect(days.map(([d]) => d)).toEqual(['2099-12-01', '2099-12-02']);
    const detail = {
      '2099-12-01': [{ aFaire: { idDevoir: 1, contenu: btoa('<p>Ex 1 &amp; 2</p>') } }],
    };
    expect(buildHomework(days, detail)).toEqual([
      { id: '1', subject: 'MATHS', dueDate: '2099-12-01', done: false, content: 'Ex 1 & 2' },
      { id: '2', subject: 'FRANCAIS', dueDate: '2099-12-02', done: true, content: '' },
    ]);
  });
  it('ignore les notes sans valeur', () => {
    expect(
      normalizeGrades([
        { id: 1, valeur: '' },
        { id: 2, valeur: '14', libelleMatiere: 'ANGLAIS' },
      ]),
    ).toHaveLength(1);
  });
});
