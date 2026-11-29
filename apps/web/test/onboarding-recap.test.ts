import { describe, expect, it } from 'vitest';
import type { OnboardingContext } from '@panel/shared';
import { visibleSteps } from '@panel/shared';
import { buildRecap } from '../src/panel/onboarding/recap';

const ctx = (over: Partial<OnboardingContext> = {}): OnboardingContext => ({
  edServerEnabled: true,
  edLinked: false,
  googleEnabled: true,
  googleCalendar: false,
  googleGmail: false,
  hasPassword: true,
  totpEnabled: false,
  ...over,
});
const recap = (c: OnboardingContext, skipped: ('ed' | 'google' | 'security')[] = []) =>
  buildRecap({ step: 'done', skipped }, c, visibleSteps(c));

describe('récapitulatif de fin', () => {
  it('tout passé : rien n’est connecté, chaque ligne renvoie aux Paramètres', () => {
    const items = recap(ctx(), ['ed', 'google', 'security']);
    expect(items.map((i) => [i.label, i.status])).toEqual([
      ['École Directe', 'skipped'],
      ['Google Agenda', 'todo'],
      ['Gmail', 'todo'],
      ['Double authentification', 'skipped'],
    ]);
    expect(items.map((i) => i.settingsHash)).toEqual([
      'connexions',
      'connexions',
      'connexions',
      'securite',
    ]);
  });

  it('tout connecté : chaque ligne est faite', () => {
    const items = recap(
      ctx({ edLinked: true, googleCalendar: true, googleGmail: true, totpEnabled: true }),
    );
    expect(items.every((i) => i.status === 'done')).toBe(true);
  });

  it('Google à moitié : Agenda fait, Gmail à faire', () => {
    const items = recap(ctx({ googleCalendar: true }));
    expect(items.find((i) => i.label === 'Google Agenda')?.status).toBe('done');
    expect(items.find((i) => i.label === 'Gmail')?.status).toBe('todo');
  });

  it('les étapes sans objet n’apparaissent pas', () => {
    const labels = recap(
      ctx({ googleEnabled: false, hasPassword: false, edServerEnabled: false }),
    ).map((i) => i.label);
    expect(labels).toEqual([]);
  });
});
