#!/usr/bin/env node
/**
 * Diagnostic de connexion École Directe — à lancer SUR LE VPS (IP « normale »), directement vers
 * api.ecoledirecte.com, pour savoir quel protocole accepte votre compte.
 *
 *   node tools/ed-login-test.mjs                 # demande l'identifiant et le mot de passe (saisie masquée)
 *   ED_USER=prenom.nom ED_PASS='…' node tools/ed-login-test.mjs
 *   node tools/ed-login-test.mjs --legacy        # ajoute l'ancienne forme (v4.75.0, mot de passe encodé 2×)
 *
 * Une tentative par protocole (2 par défaut, 3 avec --legacy) : École Directe peut bloquer un compte après
 * plusieurs échecs, ne relancez pas en boucle. N'affiche que des codes : jamais le mot de passe, les jetons,
 * ni de données personnelles. Rien n'est enregistré.
 */
import readline from 'node:readline';

const BASE = 'https://api.ecoledirecte.com/v3';
const WEB_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';
const MOBILE_UA =
  'BlocksDirecte/1.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148  EDMOBILE v8.0.0';

const tok = (name, value) => (value ? { [name]: value } : {});
const form = (payload) => `data=${encodeURIComponent(JSON.stringify(payload))}`;

function ask(question, hidden = false) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true,
    });
    if (hidden) {
      rl._writeToOutput = (s) => {
        if (s.includes(question)) process.stdout.write(question);
      };
    }
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer);
    });
  });
}

async function gtkCookies() {
  const res = await fetch(`${BASE}/login.awp?gtk=1&v=4.104.3`, {
    headers: { 'user-agent': WEB_UA },
  });
  const pairs = res.headers
    .getSetCookie()
    .map((l) => l.split(';')[0].trim())
    .filter((kv) => kv.includes('='));
  const gtk = pairs.find((kv) => kv.startsWith('GTK='))?.slice(4);
  return { cookie: pairs.join('; '), gtk, count: pairs.length };
}

const VARIANTS = {
  web: {
    label: 'web (hacf-fr/ecoledirecte_api : v4.104.3, tous les cookies GTK, en-têtes navigateur)',
    async run(identifiant, password) {
      const { cookie, gtk, count } = await gtkCookies();
      const headers = {
        'content-type': 'application/x-www-form-urlencoded',
        'user-agent': WEB_UA,
        accept: 'application/json, text/plain, */*',
        'accept-language': 'fr-FR,fr;q=0.9',
        origin: 'https://www.ecoledirecte.com',
        referer: 'https://www.ecoledirecte.com/',
        ...(gtk ? { 'x-gtk': gtk, cookie } : {}),
      };
      const res = await fetch(`${BASE}/login.awp?v=4.104.3`, {
        method: 'POST',
        headers,
        body: form({ identifiant, motdepasse: password, isReLogin: false }),
      });
      return {
        res,
        note: `cookies GTK reçus : ${count}${gtk ? '' : ' (GTK ABSENT)'}`,
        qcmVariants: (h, json) => [
          ['x-token seul', { ...headers, ...tok('x-token', h.get('x-token') ?? json.token) }],
          [
            'x-token + 2fa-token',
            {
              ...headers,
              ...tok('x-token', h.get('x-token') ?? json.token),
              ...tok('2fa-token', h.get('2fa-token')),
            },
          ],
          ['2fa-token seul', { ...headers, ...tok('2fa-token', h.get('2fa-token')) }],
        ],
        qcmUrl: `${BASE}/connexion/doubleauth.awp?verbe=get&v=4.104.3`,
      };
    },
  },
  mobile: {
    label: 'mobile (BlocksHub/BlocksDirecte : v8.0.0, UA EDMOBILE, sans GTK)',
    async run(identifiant, password) {
      const res = await fetch(`${BASE}/login.awp?v=8.0.0`, {
        method: 'POST',
        headers: { 'content-type': 'x-www-form-urlencoded', 'user-agent': MOBILE_UA },
        body: form({ identifiant, motdepasse: password, isReLogin: false, uuid: '' }),
      });
      const mobileHeaders = { 'content-type': 'x-www-form-urlencoded', 'user-agent': MOBILE_UA };
      return {
        res,
        note: '',
        qcmVariants: (h) => [
          ['2fa-token', { ...mobileHeaders, ...tok('2fa-token', h.get('2fa-token')) }],
        ],
        qcmUrl: `${BASE}/connexion/doubleauth.awp?verbe=get&v=8.0.0`,
      };
    },
  },
  legacy: {
    label: 'ancienne forme de Panel (v4.75.0, mot de passe encodé deux fois, GTK seul)',
    async run(identifiant, password) {
      const { gtk } = await gtkCookies();
      const res = await fetch(`${BASE}/login.awp?v=4.75.0`, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'user-agent': WEB_UA,
          ...(gtk ? { 'x-gtk': gtk, cookie: `GTK=${gtk}` } : {}),
        },
        body: form({
          identifiant,
          motdepasse: encodeURIComponent(password),
          isReLogin: false,
          uuid: '',
          fa: [],
        }),
      });
      return { res, note: '' };
    },
  },
};

function verdict(code) {
  switch (code) {
    case 200:
      return '✅ connexion acceptée (pas de double authentification)';
    case 250:
      return '✅ identifiants acceptés — double authentification (QCM) demandée';
    case 505:
      return '❌ identifiants refusés (505)';
    case 522:
      return '❌ identifiants refusés (522)';
    case 517:
      return "⚠️ version d'API refusée (517)";
    case 74:
    case 535:
      return '⛔ compte/IP bloqué temporairement';
    default:
      return `⚠️ code inattendu`;
  }
}

const identifiant = process.env.ED_USER || (await ask('Identifiant École Directe : '));
const password = process.env.ED_PASS || (await ask('Mot de passe (masqué) : ', true));
if (!identifiant || !password) {
  console.error('Identifiant et mot de passe requis.');
  process.exit(1);
}

const names = ['web', 'mobile', ...(process.argv.includes('--legacy') ? ['legacy'] : [])];
console.log(`\nTest depuis ${process.platform}, une tentative par protocole.\n`);
let accepted = 0;
for (const name of names) {
  const v = VARIANTS[name];
  try {
    const { res, note, qcmVariants, qcmUrl } = await v.run(identifiant, password);
    const text = await res.text();
    let json = {};
    try {
      json = JSON.parse(text);
    } catch {
      /* non JSON */
    }
    const code = json.code;
    console.log(`• ${v.label}`);
    console.log(
      `  HTTP ${res.status} · code École Directe : ${code ?? 'aucun'} · ${verdict(code)}`,
    );
    if (note) console.log(`  ${note}`);
    if (res.headers.get('x-token') || json.token) console.log('  jeton reçu : oui');
    if (res.headers.get('2fa-token')) console.log('  2fa-token reçu : oui');
    if (code === 200 && json.data?.accounts?.[0]) {
      const a = json.data.accounts[0];
      console.log(
        `  type de compte : ${a.typeCompte} · élèves rattachés : ${a.profile?.eleves?.length ?? (a.typeCompte === 'E' ? 1 : 0)}`,
      );
    }
    if (code === 200 || code === 250) accepted += 1;
    if (code === 250 && qcmVariants) {
      // Demande de la question (lecture seule, sans répondre) avec chaque combinaison d'en-têtes.
      for (const [label, h] of qcmVariants(res.headers, json)) {
        try {
          const q = await fetch(qcmUrl, { method: 'POST', headers: h, body: form({}) });
          const qj = await q.json().catch(() => ({}));
          console.log(
            `  QCM avec ${label} : HTTP ${q.status} · code ${qj.code ?? 'aucun'}${qj.code === 200 ? ' ✅ question reçue' : ''}`,
          );
        } catch (err) {
          console.log(
            `  QCM avec ${label} : erreur réseau (${err instanceof Error ? err.message : err})`,
          );
        }
      }
    }
    if (res.status >= 400 && code === undefined)
      console.log(`  réponse non JSON (${text.length} octets)`);
  } catch (err) {
    console.log(`• ${v.label}\n  ❌ erreur réseau : ${err instanceof Error ? err.message : err}`);
  }
  console.log('');
}
console.log(
  accepted === 0
    ? "Aucun protocole n'accepte ces identifiants depuis cette machine : vérifiez l'identifiant (pas l'e-mail) et le mot de passe en vous connectant sur ecoledirecte.com."
    : "Au moins un protocole accepte votre compte : reportez le résultat à l'assistant (quels protocoles ont réussi).",
);
