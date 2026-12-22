import { describe, expect, it } from 'vitest';
import { pagePath, readPushMessage } from '../sw/push';
import { strategyFor } from '../sw/policy';

const ORIGIN = 'https://panel.test';

describe('notifications push', () => {
  it('lit le contenu envoyé par l’API', () => {
    const message = { title: 'Nouvelle note', body: 'SVT', url: '/app/-/grades', tag: 'x' };
    expect(readPushMessage(JSON.stringify(message))).toEqual(message);
  });

  it('affiche une notification générique si le contenu est illisible', () => {
    for (const text of [undefined, '', 'null', '{}', 'pas du JSON']) {
      expect(readPushMessage(text).title).toBe('Panel');
    }
  });

  it('n’ouvre que des pages de l’application', () => {
    expect(pagePath('/app/-/grades?x=1#y', ORIGIN)).toBe('/app/-/grades?x=1#y');
    expect(pagePath('https://evil.test/a', ORIGIN)).toBe('/');
    expect(pagePath('//evil.test/a', ORIGIN)).toBe('/');
    expect(pagePath(undefined, ORIGIN)).toBe('/');
  });

  it('l’état des notifications est toujours lu en direct', () => {
    expect(strategyFor('GET', new URL(`${ORIGIN}/api/push`), 'cors', ORIGIN)).toBe('network');
  });
});
