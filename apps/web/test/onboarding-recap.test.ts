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
  ...over,
});
const recap = (c: OnboardingContext, skipped: ('ed' | 'google')[] = []) =>
  buildRecap({ step: 'done', skipped }, c, visibleSteps(c));

describe('récapitulatif de fin', () => {
  it('tout passé : rien n’est connecté, chaque ligne renvoie aux Paramètres', () => {
    const items = recap(ctx(), ['ed', 'google']);
    expect(items.map((i) => [i.label, i.status])).toEqual([
      ['École Directe', 'skipped'],
      ['Google Agenda', 'todo'],
      ['Gmail', 'todo'],
    ]);
    expect(items.map((i) => i.settingsSection)).toEqual(['connexions', 'connexions', 'connexions']);
  });

  it('tout connecté : chaque ligne est faite', () => {
    const items = recap(ctx({ edLinked: true, googleCalendar: true, googleGmail: true }));
    expect(items.every((i) => i.status === 'done')).toBe(true);
  });

  it('Google à moitié : Agenda fait, Gmail à faire', () => {
    const items = recap(ctx({ googleCalendar: true }));
    expect(items.find((i) => i.label === 'Google Agenda')?.status).toBe('done');
    expect(items.find((i) => i.label === 'Gmail')?.status).toBe('todo');
  });

  it('Gmail désactivé sur l’instance : seul l’Agenda est demandé', () => {
    const items = recap(ctx({ googleGmailEnabled: false, googleCalendar: true }));
    expect(items.map((i) => i.label)).toEqual(['École Directe', 'Google Agenda']);
  });

  it('les étapes sans objet n’apparaissent pas', () => {
    const labels = recap(ctx({ googleEnabled: false, edServerEnabled: false })).map((i) => i.label);
    expect(labels).toEqual([]);
  });

  it('Pronote proposé : la ligne scolaire nomme les deux, puis le service rattaché', () => {
    expect(recap(ctx({ pronoteEnabled: true }), ['ed'])[0]).toMatchObject({
      label: 'École Directe ou Pronote',
      status: 'skipped',
    });
    expect(recap(ctx({ pronoteEnabled: true, pronoteLinked: true }))[0]).toMatchObject({
      label: 'Pronote',
      status: 'done',
    });
    expect(
      recap(ctx({ edServerEnabled: false, googleEnabled: false, pronoteEnabled: true })),
    ).toMatchObject([{ label: 'Pronote' }]);
  });
});
