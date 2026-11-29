import postcss from 'postcss';
import { describe, expect, it } from 'vitest';
import hoverMedia, { splitHoverSelectors } from '../postcss-hover-media';

const run = (css: string) => postcss([hoverMedia()]).process(css, { from: undefined }).css;
const squash = (s: string) => s.replace(/\s+/g, '');

describe('postcss-hover-media', () => {
  it('sépare les sélecteurs :hover des autres', () => {
    expect(splitHoverSelectors(['.a:hover', '.a:focus-visible'])).toEqual({
      hover: ['.a:hover'],
      other: ['.a:focus-visible'],
    });
  });

  it('enveloppe une règle :hover, garde le reste en place', () => {
    expect(squash(run('.a:hover{color:red}'))).toBe(
      '@media(hover:hover){.a:hover{color:red}}',
    );
    const out = squash(run('.a:hover,.a:focus-visible{color:red}'));
    expect(out).toBe('.a:focus-visible{color:red}@media(hover:hover){.a:hover{color:red}}');
  });

  it('ne touche ni les règles sans :hover, ni les keyframes, ni un second passage', () => {
    expect(squash(run('.a{color:red}'))).toBe('.a{color:red}');
    expect(squash(run('@keyframes x{from:hover{top:0}}'))).toContain('@keyframesx{from:hover');
    const once = run('.a:hover{color:red}');
    expect(run(once)).toBe(once);
  });

  it('fonctionne dans une media query', () => {
    expect(squash(run('@media (max-width: 800px){.a:hover{color:red}}'))).toBe(
      '@media(max-width:800px){@media(hover:hover){.a:hover{color:red}}}',
    );
  });
});
