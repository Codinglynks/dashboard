#!/usr/bin/env node
/**
 * Enregistre les réponses de l'API factice (apps/web/scripts/mock-api.mjs) pour les tests de l'application : modèles
 * Kotlin et captures d'écran. À relancer quand l'API change :
 *   node apps/android/scripts/fixtures.mjs
 */
import { spawn } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const PORT = 8899;
const origin = `http://localhost:${PORT}`;
const file = fileURLToPath(
  new URL('../android/app/src/test/resources/fixtures.json', import.meta.url),
);
const day = (date) => date.toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' });
const plus = (date, days) => day(new Date(Date.parse(`${date}T12:00:00Z`) + days * 86400_000));

const now = new Date();
const today = day(now);
const monday = plus(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7));

const responses = {};
let cookie = 'session=mock-session';
let csrf = '';

async function record(path, { method = 'GET', body, as = path } = {}) {
  const res = await fetch(origin + path, {
    method,
    headers: {
      cookie,
      'content-type': 'application/json',
      'x-csrf-token': csrf,
      'X-Panel-Privacy-Consent': '1',
    },
    body: body && JSON.stringify(body),
  });
  const set = res.headers.getSetCookie().map((value) => value.split(';')[0]);
  if (set.length) cookie = [...cookie.split('; '), ...set].join('; ');
  const type = res.headers.get('content-type') ?? '';
  if (!type.includes('json')) return null;
  const json = await res.json();
  responses[`${method} ${as}`] = { status: res.status, body: json };
  return json;
}

const server = spawn('node', ['apps/web/scripts/mock-api.mjs'], {
  env: { ...process.env, MOCK_PORT: String(PORT), MOCK_AI: '1', MOCK_RELEASE: '1' },
  cwd: fileURLToPath(new URL('../../..', import.meta.url)),
  stdio: 'ignore',
});
try {
  for (let attempt = 0; ; attempt++) {
    try {
      await fetch(`${origin}/api/health`);
      break;
    } catch (error) {
      if (attempt > 50) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  csrf = (await record('/api/auth/session')).csrfToken;
  for (const path of [
    '/api/auth/config',
    '/api/account',
    '/api/account/trusted-devices',
    '/api/settings',
    '/api/google/status',
    '/api/ecoledirecte/status',
    '/api/pronote/status',
    '/api/ai',
    '/api/ai/models',
    '/api/push',
    '/api/onboarding',
    '/api/announcements',
    '/api/app/release',
    '/api/tasks',
    '/api/dashboard/today',
    '/api/dashboard/today/slots',
    '/api/calendar/suggestions?days=7',
    '/api/calendar/free-slots?days=7',
    '/api/calendar/cancelled-courses',
    '/api/ecoledirecte/notes',
    '/api/ecoledirecte/grades',
    '/api/ecoledirecte/timeline',
    '/api/ecoledirecte/schoollife',
    '/api/ecoledirecte/documents',
    '/api/ecoledirecte/messages/recipients',
    '/api/ecoledirecte/messages?folder=received&classeur=0',
    '/api/ecoledirecte/messages?folder=sent&classeur=0',
    '/api/ecoledirecte/messages?folder=archived&classeur=0',
    '/api/ecoledirecte/messages?folder=draft&classeur=0',
    '/api/gmail/threads?label=INBOX',
    '/api/auth/invitation/invitation-demo',
  ])
    await record(path);

  for (const start of [-7, 0, 7, 14].map((days) => plus(monday, days))) {
    for (const part of ['', '/slots', '/travel'])
      await record(`/api/dashboard/week${part}?start=${start}`);
    await record(`/api/ecoledirecte/timetable/courses?start=${start}&end=${plus(start, 6)}`);
  }
  const { days } = await record('/api/ecoledirecte/homework');
  const dates = new Set(Object.keys(days));
  for (let i = -7; i < 14; i++) dates.add(plus(monday, i));
  for (const date of [...dates].sort()) await record(`/api/ecoledirecte/homework/${date}`);

  const exam = Object.entries(days).find(
    ([date, items]) => date > today && items.some((item) => item.interrogation),
  );
  if (exam) await record(`/api/revision/availability?examDate=${exam[0]}&google=1`);

  const student = responses['GET /api/ecoledirecte/status'].body.selectedStudentId;
  await record(`/api/ecoledirecte/goals/${student}`);
  const { messages } = responses['GET /api/ecoledirecte/messages?folder=received&classeur=0'].body;
  for (const message of messages.received.slice(0, 3))
    await record(`/api/ecoledirecte/messages/${message.id}?mode=destinataire`);
  const { list } = responses['GET /api/gmail/threads?label=INBOX'].body;
  for (const thread of list.threads.slice(0, 4)) await record(`/api/gmail/threads/${thread.id}`);

  await record('/api/admin/unlock', { method: 'POST', body: { code: '123456' } });
  for (const path of [
    'users',
    'invitations',
    'announcements',
    'logs?limit=50',
    'audit?limit=100',
    'sync-status',
    'android-minimum',
  ])
    await record(`/api/admin/${path}`);
} finally {
  server.kill();
}

const failed = Object.entries(responses).filter(([, { status }]) => status >= 400);
for (const [key, { status, body }] of failed) console.log(status, key, JSON.stringify(body));
rmSync(file, { force: true });
writeFileSync(
  file,
  `${JSON.stringify({ recordedAt: now.toISOString(), today, monday, responses }, null, 1)}\n`,
);
console.log(`${Object.keys(responses).length} réponses enregistrées.`);
