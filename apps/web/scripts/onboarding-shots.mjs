#!/usr/bin/env node
/**
 * Captures de l'assistant de première connexion et de la visite guidée, à plusieurs largeurs, en clair et en
 * sombre, avec contrôle des débordements (vérification manuelle, hors CI) :
 *
 *   MOCK_LOGGED_IN=0 node apps/web/scripts/mock-api.mjs     # terminal 1
 *   pnpm --filter @panel/web run dev                        # terminal 2
 *   node apps/web/scripts/onboarding-shots.mjs [dossier]    # nécessite le paquet « playwright »
 *
 * Largeurs : 1920×1080, 1440×900, 1280×800, 768×1024, 375×812, et 960×540 en DPR 2 (Windows à 200 %).
 * Le compte « nouveau » repart de zéro à chaque série (`restart`). Les images sont écrites dans le dossier donné
 * (par défaut `onboarding-captures/`, ignoré par git). Code de sortie 1 si un débordement horizontal est détecté.
 * Le script relance l'assistant du compte « demo » : redémarrer l'API factice avant `e2e-flows.mjs`.
 */
/* global document, window, location -- le code passé à `page.evaluate` s'exécute dans le navigateur */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');

const BASE = process.env.E2E_BASE ?? 'http://localhost:5173';
const OUT = process.argv[2] ?? 'onboarding-captures';
const SIZES = [
  { name: '1920x1080', width: 1920, height: 1080, dpr: 1 },
  { name: '1440x900', width: 1440, height: 900, dpr: 1 },
  { name: '1280x800', width: 1280, height: 800, dpr: 1 },
  { name: '768x1024', width: 768, height: 1024, dpr: 1 },
  { name: '375x812', width: 375, height: 812, dpr: 2 },
  { name: '960x540-dpr2', width: 960, height: 540, dpr: 2 },
];
const SCHEMES = ['light', 'dark'];
const problems = [];

mkdirSync(OUT, { recursive: true });

async function login(page, user) {
  await page.goto(BASE + '/login');
  // École Directe est la méthode par défaut (si le relais est configuré).
  await page.waitForSelector('#login-form');
  const panel = page.locator('#login-method label:has-text("Compte Panel")');
  if (await panel.count()) await panel.click();
  await page.fill('#login-form input[autocomplete="username"]', user);
  await page.fill('#login-form input[autocomplete="current-password"]', 'motdepasse');
  await page.click('#submit-login');
}
const titleIs = (page, t) =>
  page.waitForFunction((x) => document.querySelector('#onboarding-title')?.textContent === x, t, {
    timeout: 8000,
  });
const slug = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\W+/g, '-').toLowerCase();

/** Rien ne doit déborder horizontalement, et les boutons de navigation restent dans la fenêtre. */
async function check(page, label) {
  const r = await page.evaluate(() => {
    const vw = window.innerWidth;
    const out = [];
    if (document.documentElement.scrollWidth > vw + 1) out.push(`page plus large que la fenêtre`);
    for (const el of document.querySelectorAll(
      '.panel-onboarding-nav .button, .panel-tour-bubble, .panel-tour-bubble .button',
    )) {
      const b = el.getBoundingClientRect();
      if (b.width > 0 && (b.left < -1 || b.right > vw + 1)) out.push(`${el.className} déborde`);
    }
    const box = document.querySelector('.login-box');
    if (box && box.scrollWidth > box.clientWidth + 1) out.push('cadre : défilement horizontal');
    return out;
  });
  for (const p of r) problems.push(`${label} : ${p}`);
}

async function shoot(page, size, scheme, persona, name) {
  await check(page, `${persona} ${size.name} ${scheme} ${name}`);
  await page.screenshot({ path: join(OUT, `${persona}-${size.name}-${scheme}-${name}.png`) });
}

async function walk(browser, size, scheme, persona, user, { tour }) {
  const ctx = await browser.newContext({
    viewport: { width: size.width, height: size.height },
    colorScheme: scheme,
    deviceScaleFactor: size.dpr,
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(`${persona} ${size.name} ${scheme} : ${e.message}`));
  await login(page, user);
  // Repart de zéro (le compte existant « demo » n'a pas d'assistant en cours).
  await page.waitForFunction(() => location.pathname.startsWith('/app/'), undefined, {
    timeout: 8000,
  });
  await page.evaluate(async () => {
    const { csrfToken } = await (await fetch('/api/auth/csrf')).json();
    await fetch('/api/onboarding', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
      body: JSON.stringify({ type: 'restart' }),
    });
  });
  await page.reload();
  await page.waitForSelector('#onboarding-title', { timeout: 8000 });
  for (let i = 0; i < 8; i++) {
    const t = await page.textContent('#onboarding-title');
    await shoot(page, size, scheme, persona, `${i + 1}-${slug(t)}`);
    if (t === 'Terminé') break;
    if (t === 'Visite guidée' && tour) {
      await page.getByRole('button', { name: 'Faire le tour' }).click();
      for (let b = 0; b < 5; b++) {
        await page.waitForFunction(
          (n) => document.querySelector('.panel-tour-count')?.textContent?.startsWith(`${n} /`),
          b + 1,
          { timeout: 8000 },
        );
        await page.waitForTimeout(900);
        await shoot(page, size, scheme, persona, `tour-${b + 1}`);
        if (b < 4) await page.keyboard.press('ArrowRight');
        else await page.getByRole('button', { name: 'Terminer' }).click();
      }
      await titleIs(page, 'Terminé');
      continue;
    }
    const skip = page.getByRole('button', { name: 'Passer' });
    if (await skip.count()) await skip.click();
    else await page.locator('.panel-onboarding-primary').click();
    await page.waitForFunction(
      (p) => document.querySelector('#onboarding-title')?.textContent !== p,
      t,
      {
        timeout: 8000,
      },
    );
  }
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch();
  for (const size of SIZES) {
    for (const scheme of SCHEMES) {
      // Compte neuf : rien n'est lié (étapes « à faire »), visite complète.
      await walk(browser, size, scheme, 'neuf', 'nouveau', { tour: true });
      // Compte existant : ED et Google déjà liés, étapes détectées comme faites (relancé depuis zéro).
      await walk(browser, size, scheme, 'existant', 'demo', { tour: false });
      console.info(`${size.name} ${scheme} : ok`);
    }
  }
  await browser.close();
  if (problems.length) {
    console.error(`\n${problems.length} problème(s) :\n- ${problems.join('\n- ')}`);
    process.exitCode = 1;
  } else {
    console.info(`\nAucun débordement. Captures dans ${OUT}/`);
  }
})();
