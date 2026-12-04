// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import type { EdStatus, GoogleStatus } from '@panel/shared';
import { DENSITIES, densityFactor, toDensity } from '../src/edp/density';
import { applyDocumentSettings, readStoredSettings } from '../src/edp/EdpProvider';
import { effectiveHomePage, homePageContext } from '../src/panel/homePage';

const ed = (linked: boolean) => ({ linked }) as EdStatus;
const google = (gmail: boolean): GoogleStatus =>
  ({
    enabled: true,
    gmailEnabled: true,
    linked: true,
    email: 'a@b.c',
    needsReauth: false,
    features: { calendar: true, gmail, gmail_send: false },
  }) as GoogleStatus;

describe('densité', () => {
  it('trois valeurs, normal = 1, et repli sur normal pour une valeur inattendue', () => {
    expect(DENSITIES).toEqual(['compact', 'normal', 'large']);
    expect(densityFactor('compact')).toBeLessThan(1);
    expect(densityFactor('normal')).toBe(1);
    expect(densityFactor('large')).toBeGreaterThan(1);
    expect(toDensity('énorme')).toBe('normal');
    expect(toDensity(undefined)).toBe('normal');
  });

  beforeEach(() => {
    document.documentElement.style.removeProperty('--ui-density');
    localStorage.clear();
  });

  it('applyDocumentSettings pose --ui-density, et le retire en densité normale', () => {
    const root = document.documentElement;
    applyDocumentSettings({ displayDensity: 'large' });
    expect(root.style.getPropertyValue('--ui-density')).toBe(String(densityFactor('large')));
    applyDocumentSettings({ displayDensity: 'compact' });
    expect(root.style.getPropertyValue('--ui-density')).toBe(String(densityFactor('compact')));
    applyDocumentSettings({ displayDensity: 'normal' });
    expect(root.style.getPropertyValue('--ui-density')).toBe('');
  });

  it('le réglage survit à un rechargement (clé connue du stockage local)', () => {
    expect(readStoredSettings().displayDensity).toBe('normal');
    localStorage.setItem('panel:edp:settings', JSON.stringify({ displayDensity: 'large' }));
    expect(readStoredSettings().displayDensity).toBe('large');
  });
});

describe('page d’accueil effective', () => {
  it('Notes, Messagerie et Gmail demandent leur intégration, sinon tableau de bord', () => {
    expect(effectiveHomePage('grades', ed(false), google(false))).toBe('dashboard');
    expect(effectiveHomePage('grades', ed(true), google(false))).toBe('grades');
    expect(effectiveHomePage('gmail', ed(true), google(false))).toBe('dashboard');
    expect(effectiveHomePage('gmail', ed(true), google(true))).toBe('gmail');
    expect(effectiveHomePage('agenda', null, null)).toBe('agenda');
  });

  it('un statut absent compte comme non connecté', () => {
    expect(homePageContext(null, null)).toEqual({ edLinked: false, googleGmail: false });
  });
});
