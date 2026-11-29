#!/usr/bin/env node
/**
 * Parcours de bout en bout contre l'API factice (vérification manuelle, hors CI) :
 *
 *   MOCK_LOGGED_IN=0 node apps/web/scripts/mock-api.mjs     # terminal 1
 *   pnpm --filter @panel/web run dev                        # terminal 2
 *   node apps/web/scripts/e2e-flows.mjs                     # nécessite le paquet « playwright »
 *
 * Connexions (compte Panel, TOTP, École Directe avec et sans QCM, Google), invitation, ancienne page Tâches,
 * mail → tâche, tâches dans le cahier de texte (création, effectuée, modification, suppression, tâche liée),
 * devoir → planification → agenda, administration, déconnexion ; assistant de première connexion (parcours complet,
 * tout passé, reprise après rechargement, relance depuis les Paramètres, mini-tour, compte existant, réinitialisation
 * par un administrateur) ; signale toute requête externe.
 */
/* global document -- le code passé à `page.evaluate` / `waitForFunction` s'exécute dans le navigateur */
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
    // Les deux premières lignes d'une erreur Playwright donnent l'action puis le sélecteur attendu.
    results.push(`FAIL ${name} : ${e.message.split('\n').slice(0, 3).join(' ').trim()}`);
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

  await step('invitation expirée : message clair', async () => {
    const { ctx, page } = await fresh(browser);
    await page.goto(BASE + '/invite/expire');
    await page.waitForSelector('text=Ce lien est invalide, expiré ou déjà utilisé.', {
      timeout: 5000,
    });
    await ctx.close();
  });

  // --- Assistant de première connexion ---------------------------------------------------------------

  const waitTitle = (page, text) =>
    page.waitForFunction(
      (t) => document.querySelector('#onboarding-title')?.textContent === t,
      text,
      { timeout: 8000 },
    );
  const stateOf = (page) => page.evaluate(async () => (await fetch('/api/onboarding')).json());

  // Un même contexte pour le compte neuf : parcours complet, puis relance et reprise.
  const nina = await fresh(browser);

  await step(
    'assistant : parcours complet (compte neuf, ED avec QCM, Google, préférences, TOTP, tour)',
    async () => {
      const { page } = nina;
      await loginWith(page, 'nouveau');
      await waitTitle(page, 'Bienvenue');
      const focus = await page.evaluate(() => document.activeElement?.id);
      if (focus !== 'onboarding-title') throw new Error(`focus sur « ${focus} », pas sur le titre`);
      const live = await page.textContent('[aria-live="polite"]');
      if (!live.includes('Étape 1 sur 7 : Bienvenue')) throw new Error(`aria-live : ${live}`);

      await page.getByRole('button', { name: 'Commencer' }).click();
      await waitTitle(page, 'École Directe');
      await page.fill('#onboarding-ed-form input[autocomplete="username"]', 'qcm');
      await page.fill('#onboarding-ed-form input[autocomplete="current-password"]', 'motdepasse');
      await page.click('#onboarding-ed-form #submit-login');
      await page.waitForSelector('#A2F-login-form', { timeout: 5000 });
      await page.click('#A2F-login-form label:has-text("Mars")');
      await page.click('#A2F-login-form button[type=submit]');
      await page.waitForSelector('text=École Directe est déjà lié', { timeout: 8000 });
      await page.getByRole('button', { name: 'Suivant' }).click();

      // Google : l'autorisation redirige, la porte réaffiche l'étape Google avec les services connectés.
      await waitTitle(page, 'Google');
      await page.getByRole('button', { name: 'Connecter Google Agenda' }).click();
      await page.waitForURL(/google=connected/, { timeout: 8000 });
      await waitTitle(page, 'Google');
      await page.waitForSelector('button[aria-label="Reconnecter Google Agenda"]', {
        timeout: 8000,
      });
      await page.getByRole('button', { name: 'Connecter Gmail' }).click();
      await page.waitForSelector('button[aria-label="Reconnecter Gmail"]', { timeout: 8000 });
      await page.getByRole('button', { name: 'Suivant' }).click();

      // Préférences : densité en direct, thème, page d'accueil.
      await waitTitle(page, 'Préférences');
      await page.click('#onboarding-density label:has-text("Large")');
      const density = await page.evaluate(() =>
        document.documentElement.style.getPropertyValue('--ui-density'),
      );
      if (density !== '1.12') throw new Error(`--ui-density = « ${density} »`);
      await page.click('#onboarding-theme label[data-value="light"]');
      await page.click('#onboarding-home .drop-down-menu button.selected');
      await page.click('#onboarding-home label.option:has-text("Agenda")');
      await page.waitForFunction(
        async () => (await (await fetch('/api/auth/session')).json()).user.homePage === 'agenda',
        undefined,
        { timeout: 5000 },
      );
      await page.getByRole('button', { name: 'Suivant' }).click();

      // Sécurité : TOTP.
      await waitTitle(page, 'Sécurité');
      await page.getByRole('button', { name: 'Activer la double authentification' }).click();
      await page.fill('input[autocomplete="one-time-code"]', '123456');
      await page.getByRole('button', { name: 'Valider' }).click();
      await page.waitForSelector('text=déjà active', { timeout: 8000 });
      await page.getByRole('button', { name: 'Suivant' }).click();

      // Visite guidée : cinq bulles, puis retour à l'assistant.
      await waitTitle(page, 'Visite guidée');
      await page.getByRole('button', { name: 'Faire le tour' }).click();
      const bubbles = [];
      for (let i = 0; i < 5; i++) {
        await page.waitForSelector('.panel-tour-bubble', { timeout: 8000 });
        await page.waitForFunction(
          (n) => document.querySelector('.panel-tour-count')?.textContent?.startsWith(`${n} /`),
          i + 1,
          { timeout: 8000 },
        );
        bubbles.push(await page.textContent('.panel-tour-bubble h2'));
        const inDialog = await page.evaluate(() => document.activeElement?.getAttribute('role'));
        if (inDialog !== 'dialog') throw new Error(`bulle ${i + 1} : focus sur « ${inDialog} »`);
        if (i < 4) await page.keyboard.press('ArrowRight');
        else await page.getByRole('button', { name: 'Terminer' }).click();
      }
      if (bubbles.length !== 5) throw new Error(`bulles : ${bubbles.join(' | ')}`);
      await waitTitle(page, 'Terminé');

      // Récapitulatif : tout est connecté.
      const todo = await page.locator('text=Terminer dans les Paramètres').count();
      if (todo !== 0) throw new Error(`${todo} ligne(s) du récapitulatif non terminées`);
      await page.getByRole('button', { name: 'Terminer' }).click();
      await page.waitForURL(/\/app\/0\/agenda/, { timeout: 8000 });
      const saved = await stateOf(page);
      if (saved.status !== 'completed') throw new Error(`état serveur : ${saved.status}`);
    },
  );

  await step(
    'assistant : relance depuis les Paramètres, étape faite détectée, reprise, précédent',
    async () => {
      const { page } = nina;
      await page.goto(BASE + '/app/0/settings#presentation');
      await page.getByRole('button', { name: 'Revoir la présentation' }).click();
      await waitTitle(page, 'Bienvenue');
      await page.getByRole('button', { name: 'Commencer' }).click();
      await waitTitle(page, 'École Directe');
      // ED est déjà lié : détecté, affiché comme fait, pas redemandé.
      await page.waitForSelector('text=École Directe est déjà lié', { timeout: 5000 });
      if (await page.locator('#onboarding-ed-form').count())
        throw new Error('formulaire ED redemandé');
      await page.getByRole('button', { name: 'Suivant' }).click();
      await waitTitle(page, 'Google');
      await page.reload();
      await waitTitle(page, 'Google'); // reprise là où on s'était arrêté
      const s = await stateOf(page);
      if (s.step !== 'google' || s.status !== 'pending') throw new Error(JSON.stringify(s));
      await page.getByRole('button', { name: 'Précédent' }).click();
      await waitTitle(page, 'École Directe');
      await page.getByRole('button', { name: 'Quitter la présentation' }).click();
      await page.waitForSelector('#onboarding-title', { state: 'detached', timeout: 8000 });
      const q = await stateOf(page);
      if (q.status !== 'dismissed') throw new Error(`état serveur : ${q.status}`);
    },
  );
  await nina.ctx.close();

  await step(
    'assistant : tout passer (compte invité), reprise après rechargement, liens vers les Paramètres',
    async () => {
      const { ctx, page } = await fresh(browser);
      await page.goto(BASE + '/invite/invitation-demo');
      await page.waitForSelector('h1:has-text("Créer votre compte")');
      await page.fill('input[placeholder="Nom affiché"]', 'Jordan');
      await page.fill('input[placeholder="Nom d\'utilisateur"]', 'jordan');
      await page.fill('input[placeholder="Mot de passe"]', 'un-mot-de-passe-long');
      await page.click('#submit-login');
      // Un compte créé par invitation arrive sur l'assistant de première connexion.
      await waitTitle(page, 'Bienvenue');
      await page.getByRole('button', { name: 'Commencer' }).click();
      await waitTitle(page, 'École Directe');
      await page.getByRole('button', { name: 'Passer' }).click();
      await waitTitle(page, 'Google');
      await page.getByRole('button', { name: 'Passer' }).click();
      await waitTitle(page, 'Préférences');
      await page.reload();
      await waitTitle(page, 'Préférences'); // reprise après rechargement
      const mid = await stateOf(page);
      if (mid.skipped.join() !== 'ed,google') throw new Error(`passées : ${mid.skipped}`);
      await page.getByRole('button', { name: 'Suivant' }).click();
      await waitTitle(page, 'Sécurité');
      await page.getByRole('button', { name: 'Passer' }).click();
      await waitTitle(page, 'Visite guidée');
      await page.getByRole('button', { name: 'Passer' }).click();
      await waitTitle(page, 'Terminé');
      const links = await page.locator('text=Terminer dans les Paramètres').count();
      if (links !== 4) throw new Error(`${links} lien(s) vers les Paramètres, 4 attendus`);
      await page.locator('text=Terminer dans les Paramètres').first().click();
      await page.waitForURL(/\/app\/0\/settings#connexions/, { timeout: 8000 });
      await page.waitForSelector('#onboarding-title', { state: 'detached' });
      const end = await stateOf(page);
      if (end.status !== 'completed') throw new Error(`état serveur : ${end.status}`);
      await ctx.close();
    },
  );

  await step(
    'assistant : Échap ferme la visite, aucun raccourci pendant la visite, compte existant',
    async () => {
      const { ctx, page } = await fresh(browser);
      await loginWith(page, 'demo');
      await page.waitForURL(/\/app\/0\/dashboard/, { timeout: 8000 });
      // Compte existant : l'assistant n'est jamais proposé de lui-même.
      if (await page.locator('#onboarding-title').count()) throw new Error('assistant forcé');
      if ((await stateOf(page)).status !== 'idle') throw new Error('état serveur modifié');
      await page.goto(BASE + '/app/0/settings#presentation');
      await page.getByRole('button', { name: 'Revoir le tour' }).click();
      await page.waitForSelector('.panel-tour-bubble', { timeout: 8000 });
      await page.keyboard.press('Control+Alt+ArrowRight');
      await page.waitForTimeout(300);
      if (!page.url().includes('/settings'))
        throw new Error('un raccourci a navigué pendant la visite');
      await page.keyboard.press('Escape');
      await page.waitForSelector('.panel-tour-bubble', { state: 'detached', timeout: 5000 });
      if (!page.url().includes('/app/0/settings')) throw new Error(`retour à ${page.url()}`);
      if ((await stateOf(page)).status !== 'idle') throw new Error('le tour seul a écrit en base');
      await ctx.close();
    },
  );

  const { ctx, page } = await fresh(browser);
  await loginWith(page, 'demo');
  await page.waitForURL(/\/app\/0\/dashboard/);

  // Tâches du panel : affichées dans le Cahier de texte d'EDP, comme des devoirs.
  const tasksApi = () =>
    page.evaluate(async () => (await (await fetch('/api/tasks')).json()).tasks);
  const card = (title) =>
    page.locator(`.notebook-day.selected .detailed-task:has(h4:text-is("${title}"))`);
  const selectedTitles = () =>
    page.$$eval('.notebook-day.selected .detailed-task h4', (hs) =>
      hs.map((h) => h.textContent.trim()),
    );

  await step('ancienne page Tâches → Cahier de texte', async () => {
    await page.goto(BASE + '/app/0/tasks');
    await page.waitForURL(/\/app\/0\/homeworks/, { timeout: 8000 });
    await page.waitForSelector('.header-button-list #homeworks', { timeout: 8000 });
    if (await page.$('.header-button-list #tasks'))
      throw new Error('entrée « Tâches » encore présente');
  });

  await step('mail → tâche (affichée dans le cahier de texte)', async () => {
    await page.goto(BASE + '/app/0/gmail#m2');
    await page.waitForSelector('#message-reader h3:has-text("Match de samedi")', { timeout: 8000 });
    await page.click('button:has-text("→ Tâche")');
    await page.waitForSelector('text=Tâche créée.', { timeout: 5000 });
    await page.goto(BASE + '/app/0/homeworks');
    await page.waitForSelector('.notebook-day h4:has-text("Match de samedi")', { timeout: 8000 });
  });

  const title = 'Préparer la sortie au musée';
  await step('tâche : création depuis le cahier de texte', async () => {
    await page.goto(BASE + '/app/0/homeworks');
    await page.waitForURL(/#\d{4}-\d{2}-\d{2}/, { timeout: 8000 });
    await page.locator('.panel-new-task-button:visible').first().click();
    await page.waitForSelector('.panel-task-editor', { timeout: 5000 });
    await page.fill('.panel-task-editor input[type=text]', title);
    await page.fill('.panel-task-editor textarea', 'Autorisation signée à rendre.');
    await page.click('.panel-task-editor button[type=submit]');
    await page.waitForSelector('.panel-task-editor', { state: 'detached', timeout: 5000 });
    // Échéance proposée : le jour sélectionné, donc la tâche s'affiche en détail dans ce jour.
    await card(title).waitFor({ timeout: 5000 });
    if (!(await card(title).locator('.add-date:has-text("par Perso")').count()))
      throw new Error('mention « par Perso » absente');
  });

  await step('tâche : marquer « effectuée »', async () => {
    await card(title).locator('.task-header .check-box').click();
    await page.waitForSelector(`.detailed-task.done:has(h4:text-is("${title}"))`, {
      timeout: 5000,
    });
    await page.waitForFunction(
      async (t) =>
        (await (await fetch('/api/tasks')).json()).tasks.find((x) => x.title === t)?.status ===
        'done',
      title,
      { timeout: 5000 },
    );
    await card(title).locator('.task-header .check-box').click();
    await page.waitForSelector(`.detailed-task:not(.done):has(h4:text-is("${title}"))`, {
      timeout: 5000,
    });
  });

  await step('tâche : modifier', async () => {
    await card(title).locator('button:has-text("Modifier")').click();
    await page.waitForSelector('.panel-task-editor', { timeout: 5000 });
    await page.fill('.panel-task-editor input[type=text]', `${title} (modifiée)`);
    await page.click('.panel-task-editor button[type=submit]');
    await card(`${title} (modifiée)`).waitFor({ timeout: 5000 });
  });

  await step('tâche : supprimer', async () => {
    await card(`${title} (modifiée)`).locator('button:has-text("Supprimer")').click();
    await page.click('.panel-task-delete-pop-up button:has-text("Supprimer")');
    await card(`${title} (modifiée)`).waitFor({ state: 'detached', timeout: 5000 });
    if ((await tasksApi()).some((t) => t.title.startsWith(title)))
      throw new Error('tâche encore en base');
  });

  await step(
    'tâche liée à un contrôle : affichée après le devoir, « Réviser » en crée une',
    async () => {
      const day = await page
        .locator('.notebook-day:has(h4:has-text("PHYSIQUE-CHIMIE"))')
        .first()
        .getAttribute('id');
      await page.goto(`${BASE}/app/0/homeworks#${day};`);
      await card('Réviser le contrôle de physique').waitFor({ timeout: 8000 });
      let titles = await selectedTitles();
      if (titles[titles.indexOf('PHYSIQUE-CHIMIE') + 1] !== 'Réviser le contrôle de physique')
        throw new Error(`ordre inattendu : ${titles.join(', ')}`);
      await card('PHYSIQUE-CHIMIE').locator('.panel-linked-task-button').click();
      await page.waitForSelector('.panel-task-editor', { timeout: 5000 });
      const prefilled = await page.inputValue('.panel-task-editor input[type=text]');
      if (prefilled !== 'Réviser : PHYSIQUE-CHIMIE')
        throw new Error(`titre proposé : ${prefilled}`);
      await page.click('.panel-task-editor button[type=submit]');
      await card('Réviser : PHYSIQUE-CHIMIE').waitFor({ timeout: 5000 });
      titles = await selectedTitles();
      if (titles.indexOf('Réviser : PHYSIQUE-CHIMIE') <= titles.indexOf('PHYSIQUE-CHIMIE'))
        throw new Error(`ordre inattendu : ${titles.join(', ')}`);
    },
  );

  await step('devoir → planification → événement Calendar', async () => {
    await page.goto(BASE + '/app/0/homeworks');
    await page.waitForSelector('.plan-homework-button', { timeout: 10000 });
    await page
      .locator('.detailed-task:not(:has(.panel-task-delete)) .plan-homework-button:not(.disabled)')
      .first()
      .click();
    await page.waitForSelector('.panel-plan-pop-up', { timeout: 8000 });
    await page.locator('.panel-plan-pop-up .panel-slot').first().click();

    await page.click('.panel-plan-pop-up button:has-text("Ajouter à l’agenda")');
    await page.waitForSelector('.panel-plan-pop-up', { state: 'detached', timeout: 8000 });
    // Tâche dérivée du devoir : porte le créneau, jamais affichée en double dans le cahier.
    const derived = (await tasksApi()).filter((t) => t.source === 'ecoledirecte');
    if (derived.length !== 1 || !derived[0].scheduledStart)
      throw new Error('tâche dérivée absente');
    if (await page.locator(`.notebook-day h4:text-is("${derived[0].title}")`).count())
      throw new Error('devoir affiché en double');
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

  await step("admin : réinitialiser la présentation d'un compte", async () => {
    await page.goto(BASE + '/app/0/admin');
    const card = page.locator('.panel-task:has(h4:text-is("Sam Bernard"))');
    await card.waitFor({ timeout: 8000 });
    await card.locator('text=Présentation jamais proposée').waitFor();
    page.once('dialog', (d) => d.accept());
    await card.getByRole('button', { name: 'Réinitialiser la présentation' }).click();
    await card.locator('text=Présentation en cours').waitFor({ timeout: 8000 });
    // La personne voit l'assistant à sa prochaine visite.
    const other = await fresh(browser);
    await loginWith(other.page, 'sam');
    await waitTitle(other.page, 'Bienvenue');
    await other.ctx.close();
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
