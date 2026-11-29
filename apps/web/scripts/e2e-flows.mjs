#!/usr/bin/env node
/**
 * Parcours de bout en bout contre l'API factice (vérification manuelle, hors CI) :
 *
 *   MOCK_LOGGED_IN=0 node apps/web/scripts/mock-api.mjs     # terminal 1
 *   pnpm --filter @panel/web run dev                        # terminal 2
 *   node apps/web/scripts/e2e-flows.mjs                     # nécessite le paquet « playwright »
 *
 * Connexions (compte Panel, TOTP, École Directe avec et sans QCM, Google), invitation, mail → tâche,
 * devoir → planification → agenda, administration, déconnexion ; signale toute requête externe.
 */
import { createRequire } from 'node:module';

// require (et non import) : Playwright peut être installé hors du dépôt (NODE_PATH), ignoré par les imports ESM.
const { chromium } = createRequire(import.meta.url)('playwright');

const BASE = process.env.E2E_BASE ?? 'http://localhost:5173';
const results = [];
async function step(name, fn) {
  try {
    await fn();
    results.push(`OK   ${name}`);
  } catch (e) {
    results.push(`FAIL ${name} : ${e.message.split('\n')[0]}`);
  }
}
async function fresh(browser) {
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    colorScheme: 'dark',
  });
  const page = await ctx.newPage();
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.hostname !== 'localhost') results.push(`EXTERNAL ${r.url()}`);
  });
  page.on('pageerror', (e) => results.push(`PAGEERROR ${e.message}`));
  return { ctx, page };
}
const loginWith = async (page, user) => {
  await page.goto(BASE + '/login');
  await page.fill('#login-form input[autocomplete="username"]', user);
  await page.fill('#login-form input[autocomplete="current-password"]', 'motdepasse');
  await page.click('#submit-login');
};
(async () => {
  const browser = await chromium.launch();

  await step('connexion compte Panel', async () => {
    const { ctx, page } = await fresh(browser);
    await loginWith(page, 'demo');
    await page.waitForURL(/\/app\/0\/dashboard/, { timeout: 8000 });
    await ctx.close();
  });

  await step('connexion Panel + TOTP (mauvais code puis bon code)', async () => {
    const { ctx, page } = await fresh(browser);
    await loginWith(page, 'totp');
    await page.waitForSelector('#totp-login-form', { timeout: 5000 });

    await page.fill('#totp-login-form input', '000000');
    await page.click('#totp-login-form button[type=submit]');
    await page.waitForSelector('.A2F-error-message', { timeout: 5000 });
    await page.fill('#totp-login-form input', '123456');
    await page.click('#totp-login-form button[type=submit]');
    await page.waitForURL(/\/app\/0\/dashboard/, { timeout: 8000 });
    await ctx.close();
  });

  await step('connexion École Directe sans QCM', async () => {
    const { ctx, page } = await fresh(browser);
    await page.goto(BASE + '/login');
    await page.click('#login-method label:has-text("École Directe")');
    await page.fill('#login-form input[autocomplete="username"]', 'eleve');
    await page.fill('#login-form input[autocomplete="current-password"]', 'motdepasse');
    await page.click('#submit-login');
    await page.waitForURL(/\/app\/0\/dashboard/, { timeout: 8000 });
    await ctx.close();
  });

  await step('connexion École Directe avec QCM (A2FLogin)', async () => {
    const { ctx, page } = await fresh(browser);
    await page.goto(BASE + '/login');
    await page.click('#login-method label:has-text("École Directe")');
    await page.fill('#login-form input[autocomplete="username"]', 'qcm');
    await page.fill('#login-form input[autocomplete="current-password"]', 'motdepasse');
    await page.click('#submit-login');
    await page.waitForSelector('#A2F-login-form', { timeout: 5000 });

    await page.click('#A2F-login-form label:has-text("Mars")');
    await page.click('#A2F-login-form button[type=submit]');
    await page.waitForURL(/\/app\/0\/dashboard/, { timeout: 8000 });
    await ctx.close();
  });

  await step('connexion Google', async () => {
    const { ctx, page } = await fresh(browser);
    await page.goto(BASE + '/login');
    await page.click('a.panel-google-button');
    await page.waitForURL(/\/app\/0\/dashboard/, { timeout: 8000 });
    await ctx.close();
  });

  await step('invitation : création de compte', async () => {
    const { ctx, page } = await fresh(browser);
    await page.goto(BASE + '/invite/invitation-demo');
    await page.waitForSelector('h1:has-text("Créer votre compte")');

    await page.fill('input[placeholder="Nom affiché"]', 'Jordan');
    await page.fill('input[placeholder="Nom d\'utilisateur"]', 'jordan');
    await page.fill('input[placeholder="Mot de passe"]', 'un-mot-de-passe-long');
    await page.click('#submit-login');
    await page.waitForURL(/\/app\/0\/settings/, { timeout: 8000 });
    await ctx.close();
  });

  await step('invitation expirée : message clair', async () => {
    const { ctx, page } = await fresh(browser);
    await page.goto(BASE + '/invite/expire');
    await page.waitForSelector('text=Ce lien est invalide, expiré ou déjà utilisé.', {
      timeout: 5000,
    });
    await ctx.close();
  });

  const { ctx, page } = await fresh(browser);
  await loginWith(page, 'demo');
  await page.waitForURL(/\/app\/0\/dashboard/);

  await step('mail → tâche', async () => {
    await page.goto(BASE + '/app/0/gmail#m2');
    await page.waitForSelector('#message-reader h3:has-text("Match de samedi")', { timeout: 8000 });
    await page.click('button:has-text("→ Tâche")');
    await page.waitForSelector('text=Tâche créée.', { timeout: 5000 });
    await page.goto(BASE + '/app/0/tasks');
    await page.waitForSelector('.panel-task h4:has-text("Match de samedi")', { timeout: 8000 });
  });

  await step('devoir → planification → événement Calendar', async () => {
    await page.goto(BASE + '/app/0/homeworks');
    await page.waitForSelector('.plan-homework-button', { timeout: 10000 });
    await page.locator('.plan-homework-button').first().click();
    await page.waitForSelector('.panel-plan-pop-up', { timeout: 8000 });
    await page.locator('.panel-plan-pop-up .panel-slot').first().click();

    await page.click('.panel-plan-pop-up button:has-text("Ajouter à l’agenda")');
    await page.waitForSelector('.panel-plan-pop-up', { state: 'detached', timeout: 8000 });
    await page.goto(BASE + '/app/0/tasks');
    await page.click('label:has-text("Planifiées")');
    await page.waitForSelector('.panel-task-scheduled', { timeout: 5000 });
    // L'Agenda est la seule vue de l'emploi du temps : l'ancien /timetable y redirige.
    await page.goto(BASE + '/app/0/timetable');
    await page.waitForURL(/\/app\/0\/agenda$/, { timeout: 8000 });
    await page.waitForSelector('.timetable-overlay.task', { timeout: 8000 });
    if (await page.$('.header-button-list #timetable'))
      throw new Error('entrée « Emploi du temps » encore présente');
  });

  await step('agenda : Ctrl+Alt+4 et lien cours → cahier de texte', async () => {
    await page.goto(BASE + '/app/0/dashboard');
    await page.waitForSelector('.header-button-list #agenda', { timeout: 8000 });
    // Le raccourci n'est actif qu'une fois la page chargée : on réessaie plutôt que de dépendre du timing.
    for (let i = 0; i < 6 && !/\/app\/0\/agenda$/.test(page.url()); i++) {
      await page.keyboard.press('Control+Alt+4');
      await page.waitForTimeout(700);
    }
    await page.waitForURL(/\/app\/0\/agenda$/, { timeout: 5000 });
    await page.locator('.timetable-course').first().click({ timeout: 10000 });
    await page.locator('a:has-text("Ouvrir le cahier de texte")').first().click({ timeout: 8000 });
    await page.waitForURL(/\/app\/0\/homeworks#\d{4}-\d{2}-\d{2}/, { timeout: 5000 });
  });

  await step('admin : invitation → lien à usage unique', async () => {
    await page.goto(BASE + '/app/0/admin');
    await page.fill('.panel-form input', 'Pour Morgane');
    await page.click('.panel-form button[type=submit]');
    await page.waitForSelector('.panel-link-pop-up code', { timeout: 5000 });
  });

  await step('déconnexion', async () => {
    await page.goto(BASE + '/app/0/dashboard');
    await page.click('#active-account');
    await page.click('#logout-button');
    await page.waitForURL(/\/login/, { timeout: 8000 });
  });
  await ctx.close();
  await browser.close();
  console.log(results.join('\n'));
  process.exitCode = results.some((r) => !r.startsWith('OK')) ? 1 : 0;
})();
