import { describe, expect, it } from 'vitest';
import {
  isAsset,
  isSessionRefused,
  isStorable,
  mustPurge,
  sessionUserId,
  shouldFallBack,
  strategyFor,
} from '../sw/policy';

const ORIGIN = 'https://panel.example.fr';
const url = (path: string) => new URL(path, ORIGIN);

describe('service worker : stratégie par requête', () => {
  it('navigation dans l’application : coquille enregistrée', () => {
    expect(strategyFor('GET', url('/app/0/grades'), 'navigate', ORIGIN)).toBe('shell');
    expect(strategyFor('GET', url('/login'), 'navigate', ORIGIN)).toBe('shell');
  });

  it('fichiers du build et de public/ : cache d’abord', () => {
    for (const path of [
      '/assets/index-abc.js',
      '/assets/index-abc.css',
      '/fonts/Luciole/Luciole-Regular.woff2',
      '/icons/icon-192.png',
      '/favicon.svg',
      '/manifest.json',
    ]) {
      expect(strategyFor('GET', url(path), 'no-cors', ORIGIN)).toBe('asset');
    }
  });

  it('lectures de l’API : réseau d’abord avec copie enregistrée', () => {
    for (const path of [
      '/api/auth/session',
      '/api/tasks',
      '/api/ecoledirecte/notes?year=',
      '/api/ecoledirecte/homework/2026-12-01',
      '/api/ecoledirecte/timetable/courses?start=2026-11-30&end=2026-12-06',
      '/api/dashboard/week?start=2026-11-30',
      '/api/gmail/threads?label=INBOX',
      '/api/account/avatar?v=1',
    ]) {
      expect(strategyFor('GET', url(path), 'cors', ORIGIN)).toBe('data');
    }
  });

  it('jamais enregistrés : mutations, CSRF, rechargement, corps des mails, OAuth, autre origine', () => {
    expect(strategyFor('POST', url('/api/tasks'), 'cors', ORIGIN)).toBe('network');
    expect(strategyFor('PUT', url('/api/ecoledirecte/homework/done'), 'cors', ORIGIN)).toBe(
      'network',
    );
    expect(strategyFor('GET', url('/api/auth/csrf'), 'cors', ORIGIN)).toBe('network');
    expect(strategyFor('GET', url('/api/app/refresh'), 'cors', ORIGIN)).toBe('network');
    expect(strategyFor('GET', url('/api/app/release'), 'cors', ORIGIN)).toBe('network');
    for (const path of [
      '/api/gmail/threads/18c2f',
      '/api/gmail/messages/18c2f/attachments/1',
      '/api/gmail/image?t=v1.a.b',
    ])
      expect(strategyFor('GET', url(path), 'cors', ORIGIN)).toBe('network');
    expect(strategyFor('GET', url('/api/auth/google/callback?code=x'), 'navigate', ORIGIN)).toBe(
      'network',
    );
    expect(strategyFor('GET', url('/api/auth/invitation/tok'), 'cors', ORIGIN)).toBe('network');
    for (const path of [
      '/api/ecoledirecte/files/NODEVOIR/12?name=bulletin.pdf',
      '/api/pronote/files/devoir/12',
      '/api/ai',
      '/api/ai/models',
      '/api/revision/availability?examDate=2027-01-12&google=1',
      '/api/admin/users',
      '/api/admin/logs?limit=50',
      '/api/account/trusted-devices',
    ]) {
      expect(strategyFor('GET', url(path), 'cors', ORIGIN)).toBe('network');
    }
    expect(strategyFor('GET', url('/version.json'), 'cors', ORIGIN)).toBe('network');
    expect(strategyFor('GET', url('/sw.js'), 'cors', ORIGIN)).toBe('network');
    expect(strategyFor('GET', new URL('https://autre.example.com/a.js'), 'no-cors', ORIGIN)).toBe(
      'network',
    );
  });

  it('seules les réponses 200 sont enregistrées ; repli sur la copie pour les erreurs serveur', () => {
    expect(isStorable(200, 'basic')).toBe(true);
    expect(isStorable(204, 'basic')).toBe(false);
    expect(isStorable(409, 'basic')).toBe(false);
    expect(isStorable(200, 'opaque')).toBe(false);
    expect(isSessionRefused(401)).toBe(true);
    expect(isSessionRefused(403)).toBe(false);
    expect(isSessionRefused(409)).toBe(false);
    expect(shouldFallBack(502)).toBe(true);
    expect(shouldFallBack(429)).toBe(true);
    expect(shouldFallBack(409)).toBe(false);
    expect(shouldFallBack(200)).toBe(false);
  });
});

describe('service worker : données d’un seul compte', () => {
  it('lit le compte de la session', () => {
    expect(sessionUserId({ authenticated: true, user: { id: 'u1' } })).toBe('u1');
    expect(sessionUserId({ authenticated: false })).toBeNull();
    expect(sessionUserId(null)).toBeNull();
  });

  it('efface les données à la déconnexion et au changement de compte', () => {
    expect(mustPurge(undefined, 'u1')).toBe(false);
    expect(mustPurge('u1', 'u1')).toBe(false);
    expect(mustPurge('u1', 'u2')).toBe(true);
    expect(mustPurge('u1', null)).toBe(true);
    expect(mustPurge(undefined, null)).toBe(true);
  });

  it("une page renvoyée à la place d'un fichier du build n'est jamais gardée", () => {
    expect(isAsset(true, 'text/javascript')).toBe(true);
    expect(isAsset(true, null)).toBe(true);
    expect(isAsset(true, 'text/html; charset=utf-8')).toBe(false);
    expect(isAsset(false, 'text/javascript')).toBe(false);
  });
});
