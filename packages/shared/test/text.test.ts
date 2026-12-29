import { describe, expect, it } from 'vitest';
import { removeBetween } from '../src';

describe('removeBetween', () => {
  it('retire chaque passage et garde un délimiteur jamais fermé', () => {
    expect(removeBetween('<p>a</p> <b>b</b> < c', '<', '>')).toBe('a b < c');
  });

  it('retire aussi ce que les premiers retraits font apparaître', () => {
    expect(removeBetween('a<!-<!-- x -->- y -->b', '<!--', '-->')).toBe('ab');
  });
});
