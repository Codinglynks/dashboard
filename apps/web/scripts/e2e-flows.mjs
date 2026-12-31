#!/usr/bin/env node
/**
 * Parcours de bout en bout contre l'API factice (vérification manuelle, hors CI) :
 *
 *   MOCK_LOGGED_IN=0 MOCK_ANNOUNCEMENTS=0 node apps/web/scripts/mock-api.mjs   # terminal 1
 *   pnpm --filter @panel/web run dev                        # terminal 2
 *   node apps/web/scripts/e2e-flows.mjs                     # nécessite le paquet « playwright »
 *   E2E_ONLY='révision|mobile : connexion' node …           # seulement ces étapes (et la première connexion)
 *
 * Connexions (compte Panel, TOTP, École Directe avec et sans QCM, Google), invitation, ancienne page Tâches,
 * mail → tâche, Gmail (libellés, conversation, synchronisation, mails à répondre, réponse, archivage, corbeille), tâches dans le cahier de texte (création, effectuée, modification, suppression, tâche liée),
 * plan de révision d'un contrôle (réglages, validation, séance cochée, déplacée, supprimée, plan supprimé, ajout
 * partiel à Google Agenda, changements faits dans Google Agenda, contrôle déplacé puis annulé),
 * assistant IA (clé, analyse, suppression, IA sans clé), devoir → planification → agenda, cours annulé supprimé de Google Agenda, administration (code et appareil de confiance), déconnexion ; assistant de première connexion (parcours complet,
 * tout passé, reprise après rechargement, relance depuis les Paramètres, mini-tour, compte existant, réinitialisation
 * par un administrateur) ; émulation mobile tactile 390×844 DPR 3 (barre du bas, feuille « Plus », tirer pour
 * rafraîchir, glisser pour marquer fait puis annuler, réglage des gestes) ; signale toute requête externe.
 */
/* global document, innerWidth, innerHeight, getComputedStyle -- le code passé à `page.evaluate` / `waitForFunction` s'exécute dans le navigateur */
import { createRequire } from 'node:module';

// require (et non import) : Playwright peut être installé hors du dépôt (NODE_PATH), ignoré par les imports ESM.
const { chromium, devices } = createRequire(import.meta.url)('playwright');

/** IA sans clé, appelée par le navigateur : toujours simulée ici. */
const KEYLESS_HOST = 'oai.endpoints.kepler.ai.cloud.ovh.net';
const BASE = process.env.E2E_BASE ?? 'http://localhost:5173';
const SETTINGS_PAGES = [
  'affichage',
  'general',
  'connexions',
  'temps-libre',
  'securite',
  'raccourcis',
  'avance',
];
const results = [];
/** E2E_ONLY=expression : étapes à lancer ; les connexions, dont les suivantes dépendent, le sont toujours. */
const ONLY = process.env.E2E_ONLY && new RegExp(`connexion compte|${process.env.E2E_ONLY}`);
async function step(name, fn) {
  if (ONLY && !ONLY.test(name)) return;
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
    if (u.hostname !== 'localhost' && u.hostname !== KEYLESS_HOST)
      results.push(`EXTERNAL ${r.url()}`);
  });
  page.on('pageerror', (e) => results.push(`PAGEERROR ${e.message}`));
  return { ctx, page };
}
const loginWith = async (page, user) => {
  await page.goto(BASE + '/login');
  // École Directe est la méthode par défaut (si le relais est configuré).
  await page.waitForSelector('#login-form');
  const panel = page.locator('#login-method label:has-text("Compte Panel")');
  if (await panel.count()) await panel.click();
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

  await step('connexion École Directe + TOTP', async () => {
    const { ctx, page } = await fresh(browser);
    await page.goto(BASE + '/login');
    await page.click('#login-method label:has-text("École Directe")');
    await page.fill('#login-form input[autocomplete="username"]', 'totp');
    await page.fill('#login-form input[autocomplete="current-password"]', 'motdepasse');
    await page.click('#submit-login');
    await page.fill('#totp-login-form input', '123456');
    await page.click('#totp-login-form button[type=submit]');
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
    'assistant : parcours complet (compte neuf, ED avec QCM, Google, préférences, tour)',
    async () => {
      const { page } = nina;
      await loginWith(page, 'nouveau');
      await waitTitle(page, 'Bienvenue');
      const focus = await page.evaluate(() => document.activeElement?.id);
      if (focus !== 'onboarding-title') throw new Error(`focus sur « ${focus} », pas sur le titre`);
      const live = await page.textContent('[aria-live="polite"]');
      if (!live.includes('Étape 1 sur 6 : Bienvenue')) throw new Error(`aria-live : ${live}`);

      await page.getByRole('button', { name: 'Commencer' }).click();
      await waitTitle(page, 'École Directe ou Pronote');
      await page.fill('.panel-onboarding #login-form input[autocomplete="username"]', 'qcm');
      await page.fill(
        '.panel-onboarding #login-form input[autocomplete="current-password"]',
        'motdepasse',
      );
      await page.click('.panel-onboarding #login-form #submit-login');
      await page.waitForSelector('#A2F-login-form', { timeout: 5000 });
      await page.click('#A2F-login-form label:has-text("Mars")');
      await page.click('#A2F-login-form button[type=submit]');
      await page.waitForSelector('text=École Directe est déjà lié', { timeout: 8000 });
      await page.getByRole('button', { name: 'Suivant' }).click();

      // Google : l'autorisation redirige, la porte réaffiche l'étape Google avec les services connectés.
      await waitTitle(page, 'Google');
      await page.getByRole('button', { name: 'Connecter Google Agenda' }).click();
      await page.waitForURL(/\/settings\/connexions$/, { timeout: 8000 });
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
      await page.goto(BASE + '/app/0/settings/general');
      await page.getByRole('button', { name: 'Revoir la présentation' }).click();
      await waitTitle(page, 'Bienvenue');
      await page.getByRole('button', { name: 'Commencer' }).click();
      await waitTitle(page, 'École Directe ou Pronote');
      // ED est déjà lié : détecté, affiché comme fait, pas redemandé.
      await page.waitForSelector('text=École Directe est déjà lié', { timeout: 5000 });
      if (await page.locator('.panel-onboarding #login-form').count())
        throw new Error('formulaire ED redemandé');
      await page.getByRole('button', { name: 'Suivant' }).click();
      await waitTitle(page, 'Google');
      await page.reload();
      await waitTitle(page, 'Google'); // reprise là où on s'était arrêté
      const s = await stateOf(page);
      if (s.step !== 'google' || s.status !== 'pending') throw new Error(JSON.stringify(s));
      await page.getByRole('button', { name: 'Précédent' }).click();
      await waitTitle(page, 'École Directe ou Pronote');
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
      // École Directe est proposé d'abord : ce parcours crée un compte Panel classique.
      await page.click('#register-method label:has-text("Compte Panel")');
      await page.fill('input[placeholder="Nom affiché"]', 'Jordan');
      await page.fill('input[placeholder="Nom d\'utilisateur"]', 'jordan');
      await page.fill('input[placeholder="Mot de passe"]', 'un-mot-de-passe-long');
      await page.check('#register-privacy-input', { force: true });
      await page.click('#submit-login');
      // Un compte créé par invitation arrive sur l'assistant de première connexion.
      await waitTitle(page, 'Bienvenue');
      await page.getByRole('button', { name: 'Commencer' }).click();
      await waitTitle(page, 'École Directe ou Pronote');
      await page.getByRole('button', { name: 'Passer' }).click();
      await waitTitle(page, 'Google');
      await page.getByRole('button', { name: 'Passer' }).click();
      await waitTitle(page, 'Préférences');
      await page.reload();
      await waitTitle(page, 'Préférences'); // reprise après rechargement
      const mid = await stateOf(page);
      if (mid.skipped.join() !== 'ed,google') throw new Error(`passées : ${mid.skipped}`);
      await page.getByRole('button', { name: 'Suivant' }).click();
      await waitTitle(page, 'Visite guidée');
      await page.getByRole('button', { name: 'Passer' }).click();
      await waitTitle(page, 'Terminé');
      const links = await page.locator('text=Terminer dans les Paramètres').count();
      if (links !== 3) throw new Error(`${links} lien(s) vers les Paramètres, 3 attendus`);
      await page.locator('text=Terminer dans les Paramètres').first().click();
      await page.waitForURL(/\/app\/0\/settings\/connexions/, { timeout: 8000 });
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
      await page.goto(BASE + '/app/0/settings/general');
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
    await page.goto(BASE + '/app/0/gmail#INBOX-th2');
    await page.waitForSelector('#message-reader h3:has-text("Match de samedi")', { timeout: 8000 });
    await page.click('button[aria-label="Créer une tâche"]');
    await page.waitForSelector('text=Tâche créée.', { timeout: 5000 });
    await page.goto(BASE + '/app/0/homeworks');
    await page.waitForSelector('.notebook-day h4:has-text("Match de samedi")', { timeout: 8000 });
  });

  await step('Messagerie École Directe : envoyer un message, puis répondre', async () => {
    await page.goto(BASE + '/app/0/messaging');
    await page.click('button[aria-label="Envoyer un message"]');
    await page.fill('input[aria-label="Rechercher un destinataire"]', 'mathematiques');
    await page.click('.panel-recipients .check-box:has-text("Mme Bernard")');
    await page.fill('.panel-compose-pop-up input[placeholder="Objet"]', 'Question sur le DM');
    await page.fill('.panel-compose-pop-up textarea', 'Bonjour');
    await page.click('.panel-compose-pop-up button[type=submit]');
    await page.waitForSelector('text=Message envoyé.', { timeout: 5000 });
    await page.waitForSelector('.panel-compose-pop-up', { state: 'detached' });
    await page.click('#inbox li:has-text("M. Fontaine")');
    await page.click('button[aria-label="Répondre"]');
    await page.waitForSelector('.panel-recipients .check-box:has-text("M. Fontaine") :checked');
  });

  const inboxRow = (name) => page.locator(`#inbox li:has(.author-name:has-text("${name}"))`);
  await step(
    'Gmail : conversation (messages repliés, le dernier ouvert) et pièce jointe',
    async () => {
      await page.goto(BASE + '/app/0/gmail');
      await inboxRow('Lucie Dupré (3)').click();
      await page.waitForSelector('.panel-mail-message', { timeout: 8000 });
      const opened = () => page.locator('.panel-mail-message .message-content').count();
      if ((await opened()) !== 1) throw new Error(`${await opened()} message(s) ouvert(s)`);
      await page.locator('.panel-mail-message-toggle').first().click();
      if ((await opened()) !== 2) throw new Error('premier message non déplié');
      const download = page.waitForEvent('download', { timeout: 5000 });
      await page.click('.attachment:has-text("plan-projet-svt.pdf")');
      if ((await download).suggestedFilename() !== 'plan-projet-svt.pdf')
        throw new Error('nom du fichier téléchargé');
    },
  );

  await step('Gmail : synchroniser affiche un mail absent du cache', async () => {
    if (await inboxRow('Vie scolaire').count()) throw new Error('mail déjà présent');
    await page.click('button[aria-label="Synchroniser"]');
    await inboxRow('Vie scolaire').waitFor({ timeout: 5000 });
  });

  const badge = (name) => inboxRow(name).locator('.interrogation-alert');
  await step(
    'Gmail : mails à répondre en tête, « Pas de réponse à donner » puis annulation',
    async () => {
      const first = page.locator('#inbox li .author-name').first();
      if (!/Vie scolaire|Lucie Dupré/.test(await first.textContent()))
        throw new Error(`premier mail : ${await first.textContent()}`);
      await inboxRow('Vie scolaire').click();
      await page.click('button[aria-label="Pas de réponse à donner"]');
      await badge('Vie scolaire').waitFor({ state: 'detached', timeout: 5000 });
      await page.click('button[aria-label="Remettre à répondre"]');
      await badge('Vie scolaire').waitFor({ timeout: 5000 });
    },
  );

  await step('Paramètres : menu, lien direct, ancienne ancre, retour de Google', async () => {
    const selected = (title) =>
      page.waitForSelector(`.panel-settings-menu a[aria-current="page"]:has-text("${title}")`);
    await page.goto(BASE + '/app/0/settings');
    await selected('Affichage');
    for (const id of SETTINGS_PAGES) {
      await page.click(`.panel-settings-menu a[href$="/settings/${id}"]`);
      await page.waitForURL(new RegExp(`/app/0/settings/${id}$`));
      await page.waitForSelector('#advanced-settings .heading');
    }
    await page.goto(BASE + '/app/0/settings/temps-libre');
    await page.waitForSelector('#panel-day-start');
    await page.goto(BASE + '/app/0/settings#securite');
    await page.waitForURL(/\/settings\/securite$/);
    await page.goto(BASE + '/settings?google=ok');
    await page.waitForURL(/\/app\/0\/settings\/connexions$/);
    await page.goto(BASE + '/app/0/settings/inconnu');
    await page.waitForURL(/\/app\/0\/settings$/);
  });

  await step('Assistant IA : clé refusée, enregistrée, analyse, puis supprimée', async () => {
    await page.goto(BASE + '/app/0/settings/connexions');
    const save = async (key) => {
      await page.fill('#panel-ai-key input', key);
      await page.click('#panel-ai-key button[type=submit]');
    };
    await save('cle-refusee-refus');
    await page.waitForSelector('text=refusée par le fournisseur', { timeout: 5000 });
    await save('cle-de-demonstration');
    await page.waitForSelector('text=Clé enregistrée.', { timeout: 5000 });
    await page.goto(BASE + '/app/0/gmail');
    await badge('Conservatoire').filter({ hasText: 'Demain • 5 min' }).waitFor({ timeout: 5000 });
    await page.goto(BASE + '/app/0/dashboard');
    await page.waitForSelector('h2:has-text("Mails à répondre (3)")', { timeout: 8000 });
    await page.goto(BASE + '/app/0/settings/connexions');
    await page.click('.setting:has-text("Supprimer la clé et les analyses") button');
    await page.click('.panel-pop-up-buttons button:has-text("Supprimer")');
    await page.waitForSelector('text=Clé supprimée.', { timeout: 5000 });
    await page.goto(BASE + '/app/0/gmail');
  });

  await step('Assistant IA sans clé : limite atteinte, analyse, puis désactivée', async () => {
    let status = 429;
    const sent = [];
    await page.route(`https://${KEYLESS_HOST}/**`, (route) => {
      sent.push(route.request());
      const content = '{"needsReply":true,"minutes":5,"dueDate":""}';
      return route.fulfill({
        status,
        headers: { 'Access-Control-Allow-Origin': '*' },
        json: { choices: [{ finish_reason: 'stop', message: { content } }] },
      });
    });
    const activate = async () => {
      await page.goto(BASE + '/app/0/settings/connexions');
      await page.click('.panel-ai-provider .selected');
      await page.locator('.panel-ai-provider label:has-text("OVHcloud")').click();
      await page.click('button:has-text("Activer")');
      await page.waitForSelector('text=IA activée.', { timeout: 5000 });
    };
    const disable = async () => {
      await page.goto(BASE + '/app/0/settings/connexions');
      await page.click('.setting:has-text("Désactiver et supprimer") button');
      await page.click('.panel-pop-up-buttons button:has-text("Désactiver")');
      await page.waitForSelector('text=IA désactivée.', { timeout: 5000 });
    };
    const analyze = async () => {
      const saved = page.waitForResponse('**/api/gmail/replies/keyless/answers');
      await page.goto(BASE + '/app/0/gmail');
      await saved;
    };
    await activate();
    await analyze();
    await page.goto(BASE + '/app/0/settings/connexions');
    await page.waitForSelector('text=La limite de l’IA gratuite est atteinte.', { timeout: 5000 });
    await disable();
    status = 200;
    await activate();
    await analyze();
    await badge('Conservatoire').filter({ hasText: 'Demain • 5 min' }).waitFor({ timeout: 5000 });
    for (const request of sent) {
      const { authorization, cookie, referer } = await request.allHeaders();
      if (authorization || cookie || referer) throw new Error('clé, cookie ou référent transmis');
    }
    if (sent.length !== 3) throw new Error(`trois appels attendus, ${sent.length} reçus`);
    await disable();
    await page.goto(BASE + '/app/0/gmail');
  });

  await step('Gmail : répondre dans la conversation', async () => {
    await inboxRow('Lucie Dupré').click();
    await page.click('button[aria-label="Répondre"]');
    await page.fill('.panel-compose-pop-up textarea', 'Parfait, on fait comme ça.');
    await page.click('.panel-compose-pop-up button[type=submit]');
    await page.waitForSelector('text=Mail envoyé.', { timeout: 5000 });
    await inboxRow('Lucie Dupré (4)').waitFor({ timeout: 5000 });
    if (await badge('Lucie Dupré').count()) throw new Error('encore à répondre après la réponse');
  });

  await step('Gmail : archiver, puis retrouver la conversation dans « Archivés »', async () => {
    await inboxRow('Bibliothèque municipale').click();
    await page.click('button[aria-label="Archiver"]');
    await page.waitForSelector('text=Conversation archivée.', { timeout: 5000 });
    await inboxRow('Bibliothèque municipale').waitFor({ state: 'detached', timeout: 5000 });
    await page.click('.folder-tooltip [data-state]');
    await page.click('.folder-button:has-text("Archivés")');
    await page.waitForSelector('#MessagesTitle:text-is("Archivés")', { timeout: 5000 });
    await inboxRow('Bibliothèque municipale').waitFor({ timeout: 5000 });
  });

  await step('Gmail : supprimer, voir la corbeille, puis restaurer', async () => {
    const openFolder = async (name) => {
      await page.click('.folder-tooltip [data-state]');
      await page.click(`.folder-button:has-text("${name}")`);
      await page.waitForSelector(`#MessagesTitle:text-is("${name}")`, { timeout: 5000 });
      // Le menu reste ouvert, par-dessus la liste, tant que la souris le survole.
      await page.mouse.move(900, 500);
    };
    await openFolder('Boîte de réception');
    await inboxRow('Conservatoire').click();
    await page.click('button[aria-label="Supprimer"]');
    await page.waitForSelector('text=Conversation mise à la corbeille.', { timeout: 5000 });
    await inboxRow('Conservatoire').waitFor({ state: 'detached', timeout: 5000 });
    await openFolder('Corbeille');
    await inboxRow('Conservatoire').click();
    await page.click('button[aria-label="Restaurer"]');
    await page.waitForSelector('text=Conversation restaurée.', { timeout: 5000 });
    await inboxRow('Conservatoire').waitFor({ state: 'detached', timeout: 5000 });
    await openFolder('Boîte de réception');
    await inboxRow('Conservatoire').waitFor({ timeout: 5000 });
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

  await step('tâche liée à un contrôle : affichée après le devoir', async () => {
    const day = await page
      .locator('.notebook-day:has(h4:has-text("PHYSIQUE-CHIMIE"))')
      .first()
      .getAttribute('id');
    await page.goto(`${BASE}/app/0/homeworks#${day};`);
    await card('Réviser le contrôle de physique').waitFor({ timeout: 8000 });
    // Les devoirs École Directe arrivent après les tâches : on attend leur contenu avant de lire l'ordre.
    await card('PHYSIQUE-CHIMIE').waitFor({ timeout: 8000 });
    const titles = await selectedTitles();
    if (titles[titles.indexOf('PHYSIQUE-CHIMIE') + 1] !== 'Réviser le contrôle de physique')
      throw new Error(`ordre inattendu : ${titles.join(', ')}`);
  });

  const REVISION = 'Réviser : MATHEMATIQUES';
  const sessions = async () => (await tasksApi()).filter((t) => t.title === REVISION);
  const openExam = async (p) => {
    const day = await p.evaluate(async () => {
      const { days } = await (await fetch('/api/ecoledirecte/homework')).json();
      return Object.keys(days).find((d) => days[d].some((h) => h.idDevoir === 9107));
    });
    await p.goto(`${BASE}/app/0/homeworks#${day};9107`);
    await p.waitForSelector('#task-9107 .panel-linked-task-button', { timeout: 8000 });
    // DetailedTask d'EDP fait défiler jusqu'au devoir après 200 ms : changer de jour avant lève une erreur.
    await p.waitForTimeout(400);
  };
  const openRevision = async (p) => {
    await openExam(p);
    await p.click('#task-9107 .panel-linked-task-button');
    await p.waitForSelector('.panel-revision-sessions li', { timeout: 8000 });
  };
  const rows = (p) => p.locator('.panel-revision-sessions li');

  await step('contrôle : plan de révision proposé, réglé, puis validé une seule fois', async () => {
    await openRevision(page);
    if ((await rows(page).count()) !== 3) throw new Error('trois séances attendues');
    await page.locator('.panel-revision-settings input').first().fill('4');
    await page.waitForFunction(
      () => document.querySelectorAll('.panel-revision-sessions li').length === 4,
    );
    await rows(page).nth(0).locator('button:has-text("Retirer")').click();
    if ((await sessions()).length) throw new Error('séances enregistrées avant validation');
    await page.click('.panel-revision-pop-up button[type=submit]');
    await page.waitForSelector('.panel-revision-pop-up', { state: 'detached', timeout: 5000 });
    if ((await sessions()).length !== 3) throw new Error('trois séances enregistrées attendues');
    await page.waitForSelector('#task-9107 :text("0 séance sur 3 faite")', { timeout: 5000 });
    // Une seconde demande rouvre le même plan.
    await openRevision(page);
    await page.waitForSelector('button:has-text("Supprimer le plan")', { timeout: 5000 });
    await page.click('.panel-revision-pop-up button[type=submit]');
    await page.waitForSelector('.panel-revision-pop-up', { state: 'detached', timeout: 5000 });
    if ((await sessions()).length !== 3) throw new Error('séances en double');
  });

  await step('plan de révision : heure prise refusée, séance cochée, puis supprimée', async () => {
    await openRevision(page);
    const time = rows(page).nth(2).locator('input[type=time]');
    const free = await time.inputValue();
    await time.fill('08:15');
    await rows(page).nth(2).locator('.panel-form-error:has-text("Vous avez cours")').waitFor();
    if (await page.isEnabled('.panel-revision-pop-up button[type=submit]'))
      throw new Error('« Valider » devrait être désactivé');
    await time.fill(free);
    await page.click('.panel-revision-pop-up button:has-text("Annuler")');
    const [first] = (await sessions()).sort((a, b) =>
      a.scheduledStart.localeCompare(b.scheduledStart),
    );
    await page.goto(`${BASE}/app/0/homeworks#${first.scheduledStart.slice(0, 10)};`);
    await card(REVISION).locator('.task-header .check-box').click();
    await page.waitForSelector(`.detailed-task.done:has(h4:text-is("${REVISION}"))`);
    await openExam(page);
    await page.waitForSelector('#task-9107 :text("1 séance sur 3 faite")', { timeout: 5000 });
    await page.goto(`${BASE}/app/0/homeworks#${first.scheduledStart.slice(0, 10)};`);
    await card(REVISION).locator('button:has-text("Supprimer")').click();
    await page.click('.panel-task-delete-pop-up button:has-text("Supprimer")');
    await card(REVISION).waitFor({ state: 'detached', timeout: 5000 });
    if ((await sessions()).length !== 2) throw new Error('deux séances attendues');
  });

  await step(
    'plan de révision : séance déplacée dans l’agenda, plan supprimé d’un coup',
    async () => {
      const before = await tasksApi();
      await page.goto(BASE + '/app/0/agenda');
      const block = page.locator(`button.timetable-overlay.task:has-text("${REVISION}")`);
      for (let i = 0; i < 4 && !(await block.count()); i++) {
        await page.locator('#timetable-page button[aria-label*="uivant"]').first().click();
        await page.waitForTimeout(800);
      }
      await block.first().click();
      const times = page.locator('.panel-move-event input[type=time]');
      await times.nth(0).fill('20:00');
      await times.nth(1).fill('21:00');
      await page.click('.panel-move-event button[type=submit]');
      await page.waitForSelector('.panel-move-event', { state: 'detached', timeout: 5000 });
      if (!(await sessions()).some((t) => t.estimatedMinutes === 60))
        throw new Error('séance non déplacée');
      await openRevision(page);
      await page.click('button:has-text("Supprimer le plan")');
      await page.click('.panel-task-delete-pop-up button:has-text("Supprimer")');
      await page.waitForSelector('.panel-task-delete-pop-up', { state: 'detached', timeout: 5000 });
      const left = await tasksApi();
      if (left.length !== before.length - 2) throw new Error('d’autres tâches ont été touchées');
      await openExam(page);
      if (await page.locator('#task-9107 .panel-homework-event').count())
        throw new Error('avancement encore affiché');
    },
  );

  /** Google Agenda simulé : échecs des prochains envois, changement fait dans Google Agenda. */
  const mockCalendar = (body) =>
    page.evaluate(
      (json) =>
        fetch('/api/mock/calendar', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: json,
        }),
      JSON.stringify(body),
    );
  await step(
    'plan de révision : ajout partiel à Google Agenda, puis « Réessayer » sans doublon',
    async () => {
      await mockCalendar({ fail: [2, 4] });
      await openRevision(page);
      await page.click('.panel-revision-pop-up button[type=submit]');
      const notice = page.locator('.panel-revision-calendar-pop-up');
      await notice.locator(':text("2 séances sur 3 ajoutées à Google Agenda")').waitFor();
      await notice.locator('button:has-text("Réessayer")').click();
      await notice.locator('.panel-form-error').waitFor();
      await notice.locator('button:has-text("Fermer")').click();
      await page
        .locator('#task-9107 .task-footer-button:has-text("Réessayer")')
        .click({ timeout: 5000 });
      await page.waitForSelector('#task-9107 :text("Google Agenda n’est pas à jour")', {
        state: 'detached',
        timeout: 5000,
      });
      const added = await sessions();
      if (added.length !== 3 || added.some((t) => t.calendarState !== 'synced'))
        throw new Error('trois séances attendues dans Google Agenda');
    },
  );

  await step('plan de révision : suit les changements faits dans Google Agenda', async () => {
    const [first, second] = await sessions();
    const start = new Date(Date.parse(first.scheduledStart) + 60 * 60_000).toISOString();
    await mockCalendar({ edit: { id: first.id, start, minutes: 50 } });
    await mockCalendar({ edit: { id: second.id } });
    // Relu à l'ouverture de Panel.
    await page.reload();
    await openExam(page);
    await page.waitForSelector('#task-9107 :text("0 séance sur 2 faite")', { timeout: 5000 });
    const moved = (await sessions()).find((t) => t.id === first.id);
    if (moved.scheduledStart !== start) throw new Error('séance non déplacée');
    // Suppression refusée par Google : le plan disparaît, ce qui reste à retirer est affiché.
    await mockCalendar({ fail: [1] });
    await openRevision(page);
    await page.click('button:has-text("Supprimer le plan")');
    await page.click('.panel-task-delete-pop-up button:has-text("Supprimer")');
    const notice = page.locator('.panel-revision-calendar-pop-up');
    await notice.locator(':text("encore dans Google Agenda")').waitFor();
    await notice.locator('button:has-text("Réessayer")').click();
    await notice.waitFor({ state: 'detached', timeout: 5000 });
    if ((await sessions()).length) throw new Error('le plan existe encore');
  });

  await step('plan de révision : contrôle déplacé, plan adapté, puis contrôle annulé', async () => {
    const mockHomework = (body) =>
      page.evaluate(
        (json) =>
          fetch('/api/mock/homework', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: json,
          }),
        JSON.stringify(body),
      );
    await openRevision(page);
    await page.click('.panel-revision-pop-up button[type=submit]');
    await page.waitForSelector('.panel-revision-pop-up', { state: 'detached', timeout: 5000 });
    const [first] = await sessions();
    await page.goto(`${BASE}/app/0/homeworks#${first.scheduledStart.slice(0, 10)};`);
    await card(REVISION).locator('.task-header .check-box').click();
    await page.waitForSelector(`.detailed-task.done:has(h4:text-is("${REVISION}"))`);

    await mockHomework({ id: 9107, day: 7 });
    await page.reload();
    await card(REVISION).locator('.interrogation-alert:text-is("contrôle déplacé")').waitFor();
    await card(REVISION).locator('button:has-text("Adapter le plan")').click();
    await page.waitForSelector('.panel-revision-pop-up :text("est déplacé au")');
    await rows(page).nth(2).waitFor();
    await page.click('.panel-revision-pop-up button[type=submit]');
    await page.waitForSelector('.panel-revision-pop-up', { state: 'detached', timeout: 5000 });
    const adapted = await sessions();
    if (adapted.length !== 3 || !adapted.some((t) => t.id === first.id && t.status === 'done'))
      throw new Error('la séance faite et deux séances replacées étaient attendues');
    if (adapted.some((t) => t.scheduledStart.slice(0, 10) >= t.linkedDate))
      throw new Error('séance après le contrôle');
    await openExam(page);
    if (await page.locator('#task-9107 :text("Adapter le plan")').count())
      throw new Error('changement encore signalé');

    // Annulé : « Garder », puis plus rien n'est signalé, même après rechargement.
    await mockHomework({ id: 9107, remove: true });
    await page.goto(`${BASE}/app/0/homeworks#${first.scheduledStart.slice(0, 10)};`);
    await page.reload();
    await card(REVISION).locator('.interrogation-alert:text-is("contrôle annulé")').waitFor();
    await card(REVISION).locator('button:has-text("Adapter le plan")').click();
    await page.click('.panel-exam-cancelled-pop-up button:has-text("Garder")');
    await page.waitForSelector('.panel-exam-cancelled-pop-up', { state: 'detached' });
    await page.reload();
    await card(REVISION).locator('button:has-text("Modifier")').click();
    await page.click('button:has-text("Supprimer le plan")');
    await page.click('.panel-task-delete-pop-up button:has-text("Supprimer")');
    await page.waitForSelector('.panel-task-delete-pop-up', { state: 'detached', timeout: 5000 });
    await mockHomework({ id: 9107, restore: true });
    await page.reload();
  });

  await step(
    'plan de révision : objectifs proposés par l’IA reliée, modifiés, gardés',
    async () => {
      const ai = (method, body) =>
        page.evaluate(
          ([m, json]) =>
            fetch('/api/ai', {
              method: m,
              headers: { 'Content-Type': 'application/json' },
              body: json,
            }),
          [method, body && JSON.stringify(body)],
        );
      const propose = page.locator('button:has-text("Proposer des objectifs")');
      const fields = page.locator('.panel-revision-sessions textarea');
      await openRevision(page);
      if (await propose.count()) throw new Error('bouton affiché sans IA reliée');
      await ai('PUT', { provider: 'anthropic', apiKey: 'cle-de-test' });
      await page.reload();
      await openRevision(page);
      const sent = page.waitForRequest('**/api/revision/objectives');
      await propose.click();
      const { statement, sessions: asked } = (await sent).postDataJSON();
      if (!statement || /<|&nbsp;/.test(statement))
        throw new Error(`énoncé inattendu : ${statement}`);
      if (asked.length !== 3) throw new Error('trois séances attendues');
      await fields.nth(2).waitFor({ timeout: 5000 });
      if ((await sessions()).length) throw new Error('séances enregistrées avant validation');
      await fields.nth(0).fill('Apprendre les définitions.');
      await page.click('.panel-revision-pop-up button[type=submit]');
      await page.waitForSelector('.panel-revision-pop-up', { state: 'detached', timeout: 5000 });
      const [first] = (await sessions()).sort((a, b) =>
        a.scheduledStart.localeCompare(b.scheduledStart),
      );
      if (first.description !== 'Apprendre les définitions.') throw new Error('objectif non gardé');
      await page.goto(`${BASE}/app/0/homeworks#${first.scheduledStart.slice(0, 10)};`);
      await card(REVISION).locator(':text("Apprendre les définitions.")').waitFor();
      await openRevision(page);
      await page.click('button:has-text("Supprimer le plan")');
      await page.click('.panel-task-delete-pop-up button:has-text("Supprimer")');
      await page.waitForSelector('.panel-task-delete-pop-up', { state: 'detached', timeout: 5000 });
      await ai('DELETE');
      await page.reload();
    },
  );

  await step('agenda : supprimer un cours annulé de Google Agenda', async () => {
    await page.goto(BASE + '/app/0/agenda');
    await page.click('.panel-slots-notice button:has-text("Voir")');
    await page.click('.panel-suggestions-pop-up li button:has-text("Supprimer")');
    await page.waitForSelector('.panel-suggestions-pop-up', { state: 'detached', timeout: 5000 });
    await page.waitForSelector('text=est encore dans Google Agenda', {
      state: 'detached',
      timeout: 5000,
    });
  });

  await step('devoir → planification → événement Calendar', async () => {
    await page.goto(BASE + '/app/0/homeworks');
    await page.waitForSelector('.detailed-task', { timeout: 10000 });
    // Le cahier s'ouvre sur le premier jour qui a du travail, qui dépend de la date du jour : on avance
    // jusqu'à un devoir École Directe à planifier.
    const plannable = page.locator(
      '.detailed-task:not(:has(.panel-task-delete)) .plan-homework-button:not(.disabled)',
    );
    for (let i = 0; i < 14 && !(await plannable.count()); i++) {
      await page.locator('.change-date-arrow').last().click();
      await page.waitForTimeout(300);
    }
    await plannable.first().click();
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
    // Sans code : seules les invitations sont affichées.
    if (await page.locator('.window-header h2:text-is("Comptes")').count())
      throw new Error('comptes affichés sans code');
  });

  // Avant le code TOTP : l'API factice garde un seul état d'ouverture pour toutes les sessions.
  await step('admin : appareil de confiance (ajout, ouverture, départ, retrait)', async () => {
    const ctx = await browser.newContext({ ...devices['Pixel 7'], colorScheme: 'dark' });
    const phone = await ctx.newPage();
    const cdp = await ctx.newCDPSession(phone);
    await cdp.send('WebAuthn.enable');
    await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2',
        transport: 'internal',
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });
    await loginWith(phone, 'demo');
    await phone.waitForURL(/\/app\/0\/dashboard/, { timeout: 8000 });
    await phone.goto(BASE + '/app/0/settings/securite');
    await phone.getByRole('button', { name: 'Faire confiance à cet appareil' }).click();
    await phone.fill('#totp-login-form input', '123456');
    await phone.click('#totp-login-form button[type=submit]');
    const device = phone.locator('.panel-identity:has-text("(cet appareil)")');
    await device.waitFor({ timeout: 8000 });
    // Ouverture sans code, et de nouveau à chaque visite.
    for (let visit = 0; visit < 2; visit++) {
      const unlocked = phone.waitForResponse((r) => r.url().endsWith('/api/admin/unlock/device'));
      await phone.goto(BASE + '/app/0/admin');
      await unlocked;
      await phone.locator('.panel-task:has(h4:text-is("Sam Bernard"))').waitFor({ timeout: 8000 });
    }
    await phone.goto(BASE + '/app/0/settings/securite');
    await device.getByRole('button', { name: 'Retirer' }).click();
    await phone.getByRole('button', { name: 'Retirer' }).last().click();
    await device.waitFor({ state: 'detached', timeout: 8000 });
    await ctx.close();
  });

  await step('admin : le code TOTP ouvre toutes les rubriques', async () => {
    await page.goto(BASE + '/app/0/admin');
    await page.getByRole('button', { name: 'Saisir le code' }).click();
    await page.fill('#totp-login-form input', '000000');
    await page.click('#totp-login-form button[type=submit]');
    await page.waitForSelector('.A2F-error-message', { timeout: 5000 });
    await page.fill('#totp-login-form input', '123456');
    await page.click('#totp-login-form button[type=submit]');
    await page.locator('.panel-task:has(h4:text-is("Sam Bernard"))').waitFor({ timeout: 8000 });
    for (const tab of ['Annonces', 'Journaux', 'Audit', 'Synchronisations', 'Comptes']) {
      await page.locator(`.panel-admin-tabs label:has-text("${tab}")`).click();
      await page.waitForTimeout(200);
      if (await page.getByRole('button', { name: 'Saisir le code' }).count())
        throw new Error(`${tab} resté verrouillé`);
    }
  });

  await step("admin : réinitialiser la présentation d'un compte", async () => {
    await page.goto(BASE + '/app/0/admin');
    const card = page.locator('.panel-task:has(h4:text-is("Sam Bernard"))');
    await card.waitFor({ timeout: 8000 });
    await card.locator('text=Présentation jamais proposée').waitFor();
    await card.getByRole('button', { name: 'Réinitialiser la présentation' }).click();
    await page.getByRole('button', { name: 'Relancer' }).click();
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

  // --- Mobile : émulation tactile 390×844, DPR 3 (barre du bas, bottom sheet, gestes) ---
  {
    const mctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 3,
      hasTouch: true,
      isMobile: true,
      colorScheme: 'dark',
    });
    const mp = await mctx.newPage();
    mp.on('pageerror', (e) => results.push(`PAGEERROR (mobile) ${e.message}`));
    const cdp = await mctx.newCDPSession(mp);
    // Glissement d'un doigt (évènements tactiles réels, pas de clic simulé).
    const drag = async (x0, y0, x1, y1, { steps = 12, release = true } = {}) => {
      const pt = (x, y) => [{ x, y }];
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(x0, y0) });
      for (let i = 1; i <= steps; i++) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: pt(x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps),
        });
        await mp.waitForTimeout(16);
      }
      if (release)
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    const checked = () => mp.locator('.upcoming-assignments input[type=checkbox]:checked').count();

    await step('mobile : connexion, barre du bas à la place du header', async () => {
      await loginWith(mp, 'demo');
      await mp.waitForURL(/\/app\/0\/dashboard/, { timeout: 8000 });
      await mp.locator('.mobile-tabbar').waitFor({ timeout: 8000 });
      if (await mp.locator('.header-container').isVisible()) throw new Error('header EDP visible');
      const labels = await mp.locator('.mobile-tab-label').allTextContents();
      if (labels.join() !== 'Accueil,Cahier,Agenda,Notes,Plus')
        throw new Error(`onglets : ${labels}`);
    });
    await step('mobile : Gmail au doigt (libellé, conversation, changer de dossier)', async () => {
      // La souris fantôme de l'émulation refermerait l'info-bulle : elle suit le doigt.
      const tap = async (selector) => {
        const target = mp.locator(selector).first();
        await target.scrollIntoViewIfNeeded();
        const box = await target.boundingBox();
        await mp.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await target.tap();
      };
      await mp.goto(BASE + '/app/0/gmail');
      await mp.waitForSelector('#inbox .author-name');
      for (const name of ['Synchroniser', 'Envoyer un mail'])
        await mp.locator(`button[aria-label="${name}"]`).waitFor({ timeout: 5000 });
      await tap('.folder-tooltip [data-state]');
      await tap('.folder-button:has-text("Orientation")');
      await mp.waitForSelector('#MessagesTitle:text-is("Lycée/Orientation")', { timeout: 5000 });
      await tap('#inbox li:has-text("Salon de l’étudiant")');
      await mp.waitForSelector('#message-reader h3:has-text("salon de l’orientation")');
      await tap('button[aria-label="Changer de dossier"]');
      await tap('.tooltip-content .folder-button:has-text("Associations")');
      await mp.waitForSelector('text=Conversation déplacée.', { timeout: 5000 });
      const overflow = await mp.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (overflow > 0) throw new Error(`débordement de ${overflow}px`);
    });
    await step('mobile : navigation par la barre du bas', async () => {
      await mp.tap('#tab-homeworks a');
      await mp.waitForURL(/\/homeworks/);
      await mp.tap('#tab-agenda a');
      await mp.waitForURL(/\/agenda/);
      if (!(await mp.locator('#tab-agenda .selected').count())) throw new Error('onglet actif');
      await mp.tap('#tab-grades a');
      await mp.waitForURL(/\/grades/);
      await mp.tap('#tab-dashboard a');
      await mp.waitForURL(/\/dashboard/);
    });
    await step('mobile : ni débordement horizontal ni barre de défilement', async () => {
      for (const page of ['dashboard', 'homeworks', 'agenda', 'settings', 'admin']) {
        await mp.goto(`${BASE}/app/0/${page}`);
        await mp.waitForTimeout(1200);
        const r = await mp.evaluate(() => ({
          ox: document.documentElement.scrollWidth - innerWidth,
          bar: getComputedStyle(document.querySelector('main.content')).scrollbarWidth,
        }));
        if (r.ox > 0 || r.bar !== 'none') throw new Error(`${page} : ${JSON.stringify(r)}`);
      }
    });
    await step('mobile : feuille « Plus » (ouverture, navigation, fermeture)', async () => {
      await mp.goto(BASE + '/app/0/dashboard');
      await mp.tap('#tab-more button');
      await mp.locator('#pop-up-background').waitFor();
      await mp.tap('.panel-more-link >> text=Paramètres');
      await mp.waitForURL(/\/settings/);
      if (await mp.locator('#pop-up-background').count()) throw new Error('feuille restée ouverte');
      await mp.tap('#tab-more button');
      await mp.locator('#pop-up-background').waitFor();
      await mp.locator('.default-closing-cross').tap();
      await mp.waitForSelector('#pop-up-background', { state: 'detached', timeout: 3000 });
    });
    await step('mobile : fermer une feuille en la glissant vers le bas', async () => {
      await mp.tap('#tab-more button');
      const box = await mp.locator('#pop-up-background').boundingBox();
      await drag(200, box.y + 40, 200, box.y + 100); // trop court : reste ouverte
      await mp.waitForTimeout(500);
      if (!(await mp.locator('#pop-up-background').count()))
        throw new Error('fermée par un geste court');
      const box2 = await mp.locator('#pop-up-background').boundingBox();
      await drag(200, box2.y + 40, 200, box2.y + 260);
      await mp.waitForSelector('#pop-up-background', { state: 'detached', timeout: 3000 });
    });
    await step('mobile : tirer pour rafraîchir (Agenda), geste court sans effet', async () => {
      await mp.goto(BASE + '/app/0/agenda');
      await mp.waitForTimeout(1800);
      const calls = [];
      mp.on('request', (r) => r.url().includes('/api/dashboard/week') && calls.push(r.url()));
      await drag(200, 150, 200, 190);
      await mp.waitForTimeout(700);
      if (calls.length) throw new Error('rafraîchi par un geste court');
      await drag(200, 150, 200, 420);
      await mp.waitForTimeout(1200);
      if (!calls.length) throw new Error("pas d'actualisation");
    });
    await step('mobile : glisser une carte pour la marquer faite, puis annuler', async () => {
      await mp.goto(BASE + '/app/0/dashboard');
      await mp.waitForTimeout(1500);
      const row = mp.locator('.upcoming-assignments').first();
      const box = await row.boundingBox();
      const before = await checked();
      await drag(box.x + 30, box.y + box.height / 2, box.x + 90, box.y + box.height / 2);
      await mp.waitForTimeout(400);
      if ((await checked()) !== before) throw new Error('validée par un geste trop court');
      await drag(box.x + 30, box.y + box.height / 2, box.x + 280, box.y + box.height / 2);
      await mp.waitForTimeout(700);
      if ((await checked()) !== before + 1) throw new Error('carte non marquée faite');
      await mp.locator('.panel-undo-button').first().tap();
      await mp.waitForTimeout(600);
      if ((await checked()) !== before) throw new Error('annulation sans effet');
    });
    await step('mobile : plan de révision au doigt (régler, valider, supprimer)', async () => {
      await openExam(mp);
      await mp.locator('#task-9107 .panel-linked-task-button').tap();
      await rows(mp).first().waitFor({ timeout: 8000 });
      await rows(mp).nth(0).locator('button:has-text("Retirer")').tap();
      const small = await mp
        .locator('.panel-revision-pop-up :is(button, input):visible')
        .evaluateAll((list) => list.filter((e) => e.getBoundingClientRect().height < 40).length);
      if (small) throw new Error(`${small} commandes trop petites`);
      await mp.locator('.panel-revision-pop-up button[type=submit]').tap();
      await mp.waitForSelector('.panel-revision-pop-up', { state: 'detached', timeout: 5000 });
      await mp.waitForSelector('#task-9107 :text("0 séance sur 2 faite")', { timeout: 5000 });
      await mp.locator('#task-9107 .panel-linked-task-button').tap();
      await mp.locator('button:has-text("Supprimer le plan")').tap();
      await mp.locator('.panel-task-delete-pop-up button:has-text("Supprimer")').tap();
      await mp.waitForSelector('.panel-task-delete-pop-up', { state: 'detached', timeout: 5000 });
      await mp.waitForSelector('#task-9107 .panel-homework-event', { state: 'detached' });
    });

    await step('mobile : Paramètres, menu puis sous-page et retour', async () => {
      await mp.goto(BASE + '/app/0/settings');
      await mp.waitForSelector('.panel-settings-menu');
      if (await mp.locator('#advanced-settings').count()) throw new Error('sous-page déjà ouverte');
      for (const id of SETTINGS_PAGES) {
        await mp.tap(`.panel-settings-menu a[href$="/settings/${id}"]`);
        await mp.waitForSelector('#advanced-settings');
        if (await mp.locator('.panel-settings-menu').count()) throw new Error('menu resté affiché');
        await mp.waitForTimeout(500);
        const over = await mp.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        if (over > 0) throw new Error(`${id} : débordement de ${over}px`);
        await mp.tap('a[aria-label="Retour aux paramètres"]');
        await mp.waitForURL(/\/app\/0\/settings$/);
      }
    });
    await step('mobile : glisser désactivé dans les Paramètres, la case reste', async () => {
      await mp.goto(BASE + '/app/0/settings/general');
      await mp.waitForTimeout(1200);
      await mp.locator('#touch-gestures label.check-box').tap();
      await mp.goto(BASE + '/app/0/dashboard');
      await mp.waitForTimeout(1500);
      const row = mp.locator('.upcoming-assignments').first();
      const box = await row.boundingBox();
      const before = await checked();
      await drag(box.x + 30, box.y + box.height / 2, box.x + 280, box.y + box.height / 2);
      await mp.waitForTimeout(600);
      if ((await checked()) !== before) throw new Error('geste actif malgré le réglage');
      await row.locator('label.check-box').tap();
      await mp.waitForTimeout(500);
      if ((await checked()) !== before + 1) throw new Error('la case ne répond plus');
    });
    await mctx.close();

    await step('tablette tactile 768×1024 : la barre d’EDP garde ses icônes visibles', async () => {
      const tctx = await browser.newContext({
        viewport: { width: 768, height: 1024 },
        hasTouch: true,
        isMobile: true,
        colorScheme: 'dark',
      });
      const tp = await tctx.newPage();
      await loginWith(tp, 'demo');
      await tp.waitForURL(/\/app\/0\/dashboard/, { timeout: 8000 });
      await tp.locator('.header-button svg').first().waitFor();
      const r = await tp.evaluate(() => {
        const b = document.querySelector('.header-button svg').getBoundingClientRect();
        return {
          bottom: b.bottom,
          h: innerHeight,
          tab: !!document.querySelector('.mobile-tabbar'),
        };
      });
      if (r.bottom > r.h || r.tab) throw new Error(JSON.stringify(r));
      await tctx.close();
    });
  }

  await ctx.close();
  await browser.close();
  console.log(results.join('\n'));
  process.exitCode = results.some((r) => !r.startsWith('OK')) ? 1 : 0;
})();
