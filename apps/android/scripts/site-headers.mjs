/**
 * En-têtes du site (`apps/web/public/_headers`, format de Cloudflare) pour l'APK : `[{ path, headers }]`, dans l'ordre du
 * fichier. Le site embarqué garde ainsi la même CSP que le site en ligne.
 */
export function parseHeaders(source) {
  const rules = [];
  for (const line of source.split('\n')) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      rules.push({ path: line.trim(), headers: {} });
      continue;
    }
    const separator = line.indexOf(':');
    const rule = rules.at(-1);
    if (separator < 0 || !rule) throw new Error(`_headers illisible : ${line}`);
    rule.headers[line.slice(0, separator).trim()] = line.slice(separator + 1).trim();
  }
  return rules;
}
