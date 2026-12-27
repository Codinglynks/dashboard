import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseHeaders } from '../scripts/site-headers.mjs';

describe('en-têtes du site embarqué', () => {
  it('lit les règles dans l’ordre, sans les commentaires', () => {
    const source = '# Note\n/*\n  X-A: 1\n  X-B: a: b\n\n/sw.js\n  Cache-Control: no-cache\n';
    expect(parseHeaders(source)).toEqual([
      { path: '/*', headers: { 'X-A': '1', 'X-B': 'a: b' } },
      { path: '/sw.js', headers: { 'Cache-Control': 'no-cache' } },
    ]);
    expect(() => parseHeaders('  X-A: 1')).toThrow();
  });

  it('garde la CSP du site', () => {
    const file = new URL('../../web/public/_headers', import.meta.url);
    const [all] = parseHeaders(readFileSync(file, 'utf8'));
    expect(all?.path).toBe('/*');
    expect(all?.headers['Content-Security-Policy']).toContain("script-src 'self'");
  });
});
