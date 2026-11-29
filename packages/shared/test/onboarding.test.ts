import { describe, expect, it } from 'vitest';
import {
  availableHomePages,
  IDLE_ONBOARDING,
  newAccountOnboarding,
  nextStep,
  onboardingActionSchema,
  prevStep,
  reduceOnboarding,
  resolveHomePage,
  resolveStep,
  stepStatus,
  visibleSteps,
  type OnboardingContext,
  type OnboardingState,
} from '../src';

const T0 = '2026-11-29T10:00:00.000Z';
const T1 = '2026-11-29T10:05:00.000Z';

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

const pending = (over: Partial<OnboardingState> = {}): OnboardingState => ({
  ...newAccountOnboarding(T0),
  ...over,
});

describe('états initiaux', () => {
  it('un compte neuf est en cours, un compte antérieur n’est jamais proposé', () => {
    expect(newAccountOnboarding(T0)).toEqual({
      status: 'pending',
      step: null,
      skipped: [],
      startedAt: T0,
      completedAt: null,
    });
    expect(IDLE_ONBOARDING.status).toBe('idle');
  });
});

describe('reduceOnboarding', () => {
  it('goto déplace sans toucher aux étapes passées (précédent, reprise)', () => {
    const s = pending({ step: 'google', skipped: ['ed'] });
    expect(reduceOnboarding(s, { type: 'goto', step: 'ed' }, T1)).toEqual({ ...s, step: 'ed' });
  });

  it('skip ajoute l’étape sans doublon, dans l’ordre canonique, et avance', () => {
    let s = pending({ step: 'google', skipped: ['security'] });
    s = reduceOnboarding(s, { type: 'skip', from: 'google', to: 'preferences' }, T1);
    expect(s.step).toBe('preferences');
    expect(s.skipped).toEqual(['google', 'security']);
    s = reduceOnboarding(s, { type: 'skip', from: 'google', to: 'preferences' }, T1);
    expect(s.skipped).toEqual(['google', 'security']);
  });

  it('advance retire l’étape faite des étapes passées', () => {
    const s = pending({ step: 'ed', skipped: ['ed', 'google'] });
    const next = reduceOnboarding(s, { type: 'advance', from: 'ed', to: 'google' }, T1);
    expect(next.step).toBe('google');
    expect(next.skipped).toEqual(['google']);
  });

  it('complete termine à l’étape Fin, dismiss quitte sans la terminer', () => {
    const done = reduceOnboarding(pending({ step: 'done' }), { type: 'complete' }, T1);
    expect(done).toMatchObject({ status: 'completed', step: 'done', completedAt: T1 });
    const quit = reduceOnboarding(pending({ step: 'ed' }), { type: 'dismiss' }, T1);
    expect(quit).toMatchObject({ status: 'dismissed', step: 'ed', completedAt: T1 });
  });

  it('restart repart de zéro depuis n’importe quel statut', () => {
    for (const status of ['idle', 'completed', 'dismissed', 'pending'] as const) {
      const s: OnboardingState = {
        status,
        step: 'tour',
        skipped: ['ed'],
        startedAt: T0,
        completedAt: T0,
      };
      expect(reduceOnboarding(s, { type: 'restart' }, T1)).toEqual({
        status: 'pending',
        step: null,
        skipped: [],
        startedAt: T1,
        completedAt: null,
      });
    }
  });

  it('hors statut pending, seules les relances ont un effet', () => {
    const actions = [
      { type: 'goto', step: 'ed' },
      { type: 'advance', from: 'welcome', to: 'ed' },
      { type: 'skip', from: 'welcome', to: 'ed' },
      { type: 'complete' },
      { type: 'dismiss' },
    ] as const;
    for (const status of ['idle', 'completed', 'dismissed'] as const) {
      const s: OnboardingState = { ...IDLE_ONBOARDING, status, step: 'done' };
      for (const a of actions) expect(reduceOnboarding(s, a, T1)).toBe(s);
    }
  });
});

describe('onboardingActionSchema', () => {
  it('accepte les actions connues et refuse le reste', () => {
    expect(onboardingActionSchema.safeParse({ type: 'goto', step: 'ed' }).success).toBe(true);
    expect(onboardingActionSchema.safeParse({ type: 'restart' }).success).toBe(true);
    expect(onboardingActionSchema.safeParse({ type: 'goto', step: 'nope' }).success).toBe(false);
    expect(onboardingActionSchema.safeParse({ type: 'skip', from: 'ed' }).success).toBe(false);
    expect(onboardingActionSchema.safeParse({ type: 'complete', status: 'idle' }).success).toBe(
      false,
    );
    expect(onboardingActionSchema.safeParse({ type: 'hack' }).success).toBe(false);
  });
});

describe('étapes visibles', () => {
  it('toutes les étapes quand tout est disponible', () => {
    expect(visibleSteps(ctx())).toEqual([
      'welcome',
      'ed',
      'google',
      'preferences',
      'security',
      'tour',
      'done',
    ]);
  });

  it('retire ED sans serveur (sauf déjà lié), Google non configuré et Sécurité sans mot de passe', () => {
    expect(visibleSteps(ctx({ edServerEnabled: false }))).not.toContain('ed');
    expect(visibleSteps(ctx({ edServerEnabled: false, edLinked: true }))).toContain('ed');
    expect(visibleSteps(ctx({ googleEnabled: false }))).not.toContain('google');
    expect(visibleSteps(ctx({ hasPassword: false }))).not.toContain('security');
  });

  it('suivant et précédent sautent les étapes retirées', () => {
    const v = visibleSteps(ctx({ googleEnabled: false, hasPassword: false }));
    expect(nextStep(v, 'ed')).toBe('preferences');
    expect(nextStep(v, 'preferences')).toBe('tour');
    expect(nextStep(v, 'done')).toBeNull();
    expect(prevStep(v, 'preferences')).toBe('ed');
    expect(prevStep(v, 'welcome')).toBeNull();
    // Depuis une étape qui n'est plus visible
    expect(nextStep(v, 'google')).toBe('preferences');
    expect(prevStep(v, 'google')).toBe('ed');
  });

  it('resolveStep : reprise à l’étape atteinte, ou à la suivante visible', () => {
    const v = visibleSteps(ctx({ googleEnabled: false }));
    expect(resolveStep(null, v)).toBe('welcome');
    expect(resolveStep('ed', v)).toBe('ed');
    expect(resolveStep('google', v)).toBe('preferences');
    expect(resolveStep('done', v)).toBe('done');
  });
});

describe('détection des étapes faites', () => {
  const at = (step: OnboardingState['step'], skipped: OnboardingState['skipped'] = []) => ({
    step,
    skipped,
  });

  it('ED lié, Google connecté et TOTP actif sont faits sans avoir été visités', () => {
    const c = ctx({
      edLinked: true,
      googleCalendar: true,
      googleGmail: true,
      totpEnabled: true,
    });
    expect(stepStatus('ed', at(null), c)).toBe('done');
    expect(stepStatus('google', at(null), c)).toBe('done');
    expect(stepStatus('security', at(null), c)).toBe('done');
    expect(stepStatus('preferences', at(null), c)).toBe('todo');
  });

  it('un seul service Google connecté est partiel', () => {
    expect(stepStatus('google', at('google'), ctx({ googleCalendar: true }))).toBe('partial');
    expect(stepStatus('google', at('google'), ctx({ googleGmail: true }))).toBe('partial');
  });

  it('la détection l’emporte sur « passée » : une étape passée puis faite est faite', () => {
    expect(stepStatus('ed', at('google', ['ed']), ctx({ edLinked: true }))).toBe('done');
    expect(stepStatus('ed', at('google', ['ed']), ctx())).toBe('skipped');
  });

  it('les autres étapes sont faites une fois dépassées', () => {
    const c = ctx();
    expect(stepStatus('welcome', at('ed'), c)).toBe('done');
    expect(stepStatus('preferences', at('ed'), c)).toBe('todo');
    expect(stepStatus('preferences', at('tour'), c)).toBe('done');
    expect(stepStatus('tour', at('done', ['tour']), c)).toBe('skipped');
  });
});

describe('page d’accueil', () => {
  it('Notes et Messagerie demandent ED, Gmail demande Google', () => {
    expect(availableHomePages({ edLinked: false, googleGmail: false })).toEqual([
      'dashboard',
      'homeworks',
      'agenda',
    ]);
    expect(availableHomePages({ edLinked: true, googleGmail: true })).toHaveLength(6);
  });

  it('repli sur le tableau de bord si la page choisie n’est plus disponible', () => {
    expect(resolveHomePage('grades', { edLinked: false, googleGmail: false })).toBe('dashboard');
    expect(resolveHomePage('agenda', { edLinked: false, googleGmail: false })).toBe('agenda');
    expect(resolveHomePage('gmail', { edLinked: false, googleGmail: true })).toBe('gmail');
  });
});
