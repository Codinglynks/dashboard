/**
 * Page de secours de l'application (`www/offline.html`), affichée quand le site n'a pas pu être chargé : premier
 * lancement hors ligne ou WebView trop ancienne. Seul ce fichier est servi depuis l'APK, donc tout y est inclus.
 * Elle reprend la page d'erreur d'EDP (Error404) avec son CSS réel, traité comme dans apps/web/vite.config.ts.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import hoverMedia from '../../web/postcss-hover-media.ts';

const require = createRequire(import.meta.url);
const webRequire = createRequire(new URL('../../web/package.json', import.meta.url));
const postcss = webRequire('postcss');
const pxtorem = webRequire('postcss-pxtorem');

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const web = (path) => read(`../../web/src/${path}`);
const config = JSON.parse(read('../capacitor.config.json'));

const edpCss = [
  'App.css',
  'components/generic/UserInputs/Button.css',
  'components/graphics/EmptyStateIllustration.css',
  'components/graphics/PanelLogo.css',
  'components/Errors/Error404.css',
]
  .map((file) => web(`vendor/edp/${file}`))
  .join('\n');

const font = readFileSync(
  require.resolve('@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'),
).toString('base64');

/** Polices par URL (Luciole) : absentes de l'APK, la page utilise Inter. */
const withoutRemoteFonts = {
  postcssPlugin: 'panel-offline-fonts',
  AtRule: { 'font-face': (rule) => void rule.remove(), import: (rule) => void rule.remove() },
};

const css = [
  `@font-face{font-family:"Inter Variable";font-weight:100 900;src:url(data:font/woff2;base64,${font}) format("woff2")}`,
  postcss([
    withoutRemoteFonts,
    hoverMedia(),
    pxtorem({ rootValue: 10, unitPrecision: 5, propList: ['*'], minPixelValue: 2 }),
  ]).process(edpCss, { from: undefined }).css,
  web('panel/tokens.css'),
  // Le logo de la page 404 d'EDP est ici celui de Panel ; zones de sécurité d'Android.
  '#error-404 .panel-logo-full-width{position:absolute;top:calc(2rem + env(safe-area-inset-top));left:2rem;font-size:var(--font-size-32)}',
  '#error-404 div#error-404-container{padding:0 var(--edp-pad-section)}',
  '#error-404-container .empty-state-illustration{width:13rem;height:auto}',
  // Zones tactiles : même règle que panel/mobile.css.
  '@media (pointer: coarse){.button{min-height:44px;box-sizing:border-box}}',
].join('\n');

const script = `
const dark = matchMedia('(prefers-color-scheme: dark)');
const applyTheme = () => {
  document.documentElement.classList.toggle('dark', dark.matches);
  document.documentElement.classList.toggle('light', !dark.matches);
};
applyTheme();
dark.addEventListener('change', applyTheme);
const open = () => location.replace(${JSON.stringify(config.server.url)});
const version = Number(/Chrome\\/(\\d+)/.exec(navigator.userAgent)?.[1] ?? 0);
if (version < ${config.android.minWebViewVersion}) {
  document.getElementById('title').textContent = 'Mise à jour nécessaire';
  document.getElementById('message').textContent =
    'Mettez à jour « Android System WebView » et Chrome depuis le Play Store, puis rouvrez Panel.';
} else {
  addEventListener('online', open);
}
document.getElementById('retry').addEventListener('click', open);
const app = window.Capacitor?.Plugins?.App;
app?.addListener('backButton', () => app.exitApp());
`;
const hash = createHash('sha256').update(script).digest('base64');

const html = `<!doctype html>
<html lang="fr" class="dark quality">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:; script-src 'sha256-${hash}'; base-uri 'none'; form-action 'none'">
<title>Panel</title>
<style>${css}</style>
</head>
<body>
<div id="error-404">
<div class="panel-logo-full-width">
<svg class="panel-logo" viewBox="0 0 64 64" role="img" aria-label="Logo Panel" xmlns="http://www.w3.org/2000/svg">
<rect x="4" y="4" width="56" height="56" rx="16" class="panel-logo-background"/>
<rect x="16" y="17" width="32" height="7" rx="3.5" class="panel-logo-bar"/>
<rect x="16" y="29" width="22" height="7" rx="3.5" class="panel-logo-bar"/>
<rect x="16" y="41" width="12" height="7" rx="3.5" class="panel-logo-bar"/>
<circle cx="43" cy="44.5" r="5.5" class="panel-logo-dot"/>
</svg>
<span class="panel-logo-name">Panel</span>
</div>
<div id="error-404-container">
<svg class="empty-state-illustration" viewBox="0 0 120 100" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
<rect x="30" y="14" width="64" height="74" rx="10" class="esi-card esi-card-back"/>
<rect x="22" y="22" width="64" height="70" rx="10" class="esi-card esi-card-front"/>
<rect x="32" y="36" width="36" height="6" rx="3" class="esi-line"/>
<rect x="32" y="50" width="26" height="6" rx="3" class="esi-line"/>
<rect x="32" y="64" width="16" height="6" rx="3" class="esi-line"/>
</svg>
<h1 id="title">Connexion impossible</h1>
<p id="message" class="funny-explanation">Panel n’a pas pu être chargé. Vérifiez votre connexion Internet, puis réessayez.</p>
<button type="button" class="button" id="retry">Réessayer</button>
</div>
</div>
<script>${script}</script>
</body>
</html>
`;

mkdirSync(new URL('../www/', import.meta.url), { recursive: true });
writeFileSync(new URL('../www/offline.html', import.meta.url), html);
// La CLI de Capacitor exige un index.html ; avec `server.url`, il n'est jamais affiché.
writeFileSync(new URL('../www/index.html', import.meta.url), html);
