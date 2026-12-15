// Règle n°1 d'AGENTS.md (interface native EDP) : aucune valeur visuelle en dur dans le code du panel.
//
// Interdit dans apps/web/src/panel/ (hors tokens.css, qui définit les variables) :
//   - couleurs littérales (#hex, rgb(), rgba(), hsl(), hsla()) ;
//   - box-shadow, border-radius et font-size littéraux (pas de var(...)).
//
// Les occurrences déjà présentes sont enregistrées par fichier dans scripts/edp-native-baseline.json :
// elles ne peuvent pas augmenter. Quand on en supprime, relancer avec --write-baseline pour réduire la base.

import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const panelDir = join(root, 'apps/web/src/panel');
const baselinePath = join(root, 'scripts/edp-native-baseline.json');
const writeBaseline = process.argv.includes('--write-baseline');

const EXCLUDED = new Set(['tokens.css']);

const RULES = [
  { name: 'couleur en dur', re: /#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla)\((?!\s*var\()/g },
  { name: 'ombre en dur', re: /\bbox-shadow\s*:(?![^;{}]*var\()/g },
  { name: 'arrondi en dur', re: /\bborder-radius\s*:(?![^;{}]*var\()[^;{}]*\d/g },
  { name: 'taille de police en dur', re: /\bfont-size\s*:(?![^;{}]*var\()[^;{}]*\d/g },
];

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(css|ts|tsx)$/.test(entry.name) && !EXCLUDED.has(entry.name)) out.push(full);
  }
  return out;
}

// Retire les commentaires pour ne pas signaler une valeur citée dans une note.
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '');
}

function countViolations(file) {
  const source = stripComments(readFileSync(file, 'utf8'));
  const found = [];
  for (const rule of RULES) {
    for (const match of source.matchAll(rule.re)) {
      const line = source.slice(0, match.index).split('\n').length;
      found.push({ rule: rule.name, line, text: match[0].trim() });
    }
  }
  return found;
}

const files = walk(panelDir).sort();
const current = {};
const details = {};
for (const file of files) {
  const key = relative(root, file).split(sep).join('/');
  const found = countViolations(file);
  if (found.length > 0) {
    current[key] = found.length;
    details[key] = found;
  }
}

if (writeBaseline) {
  writeFileSync(baselinePath, JSON.stringify(current, null, 2) + '\n');
  console.log(
    `Base écrite : ${Object.values(current).reduce((a, b) => a + b, 0)} occurrence(s) connues.`,
  );
  process.exit(0);
}

const baseline = existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, 'utf8')) : {};
const errors = [];
for (const [file, count] of Object.entries(current)) {
  const allowed = baseline[file] ?? 0;
  if (count > allowed) {
    const lines = details[file]
      .slice(-(count - allowed))
      .map((v) => `    ligne ${v.line} : ${v.rule} (${v.text})`);
    errors.push(
      `${file} : ${count} valeur(s) en dur, ${allowed} autorisée(s) par la base\n${lines.join('\n')}`,
    );
  }
}

if (errors.length > 0) {
  console.error(
    [
      'Règle n°1 (AGENTS.md § 1) : valeurs visuelles en dur ajoutées dans le panel.',
      'Utiliser les composants et les variables d’EDP (vendor/edp/App.css) ou les tokens de panel/tokens.css.',
      '',
      ...errors,
    ].join('\n'),
  );
  process.exit(1);
}

const total = Object.values(current).reduce((a, b) => a + b, 0);
console.log(
  `Règle n°1 : aucune nouvelle valeur en dur (${total} occurrence(s) connue(s) à résorber).`,
);
