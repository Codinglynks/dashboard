import { z } from 'zod';
import { goalMaxGradeSchema } from './grade-goals';

/**
 * Assistant de première connexion : types communs et logique pure (étapes, transitions, détection).
 * L'API applique `reduceOnboarding` (source de vérité), le web s'en sert pour l'affichage optimiste.
 */

/** Ordre canonique des étapes. */
export const ONBOARDING_STEPS = ['welcome', 'ed', 'google', 'preferences', 'tour', 'done'] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

/**
 * - `idle` : jamais proposé (comptes antérieurs à la fonctionnalité) : l'assistant ne s'ouvre pas de lui-même.
 * - `pending` : en cours ; il s'affiche à chaque chargement de la session, à l'étape `step`.
 * - `completed` : terminé (étape « Fin » atteinte). `dismissed` : quitté avant la fin.
 */
export const ONBOARDING_STATUSES = ['idle', 'pending', 'completed', 'dismissed'] as const;
export type OnboardingStatus = (typeof ONBOARDING_STATUSES)[number];

export const onboardingStepSchema = z.enum(ONBOARDING_STEPS);
export const onboardingStatusSchema = z.enum(ONBOARDING_STATUSES);

export interface OnboardingState {
  status: OnboardingStatus;
  /** Étape atteinte ; `null` = pas encore commencé (première étape visible). */
  step: OnboardingStep | null;
  /** Étapes passées (« Passer »), sans doublon, dans l'ordre canonique. */
  skipped: OnboardingStep[];
  startedAt: string | null;
  completedAt: string | null;
}

export const IDLE_ONBOARDING: OnboardingState = {
  status: 'idle',
  step: null,
  skipped: [],
  startedAt: null,
  completedAt: null,
};

/** État d'un compte tout juste créé (invitation, premier administrateur). */
export function newAccountOnboarding(now: string): OnboardingState {
  return { ...IDLE_ONBOARDING, status: 'pending', startedAt: now };
}

/* --------------------------------- Actions --------------------------------- */

export const onboardingActionSchema = z.discriminatedUnion('type', [
  /** Déplacement simple (précédent, reprise) : ne change ni `skipped` ni le statut. */
  z.object({ type: z.literal('goto'), step: onboardingStepSchema }).strict(),
  /** « Suivant » : `from` est faite (retirée des étapes passées), on arrive à `to`. */
  z
    .object({ type: z.literal('advance'), from: onboardingStepSchema, to: onboardingStepSchema })
    .strict(),
  /** « Passer » : `from` rejoint les étapes passées, on arrive à `to`. */
  z
    .object({ type: z.literal('skip'), from: onboardingStepSchema, to: onboardingStepSchema })
    .strict(),
  /** Étape « Fin » validée. */
  z.object({ type: z.literal('complete') }).strict(),
  /** « Quitter la présentation » avant la fin. */
  z.object({ type: z.literal('dismiss') }).strict(),
  /** « Revoir la présentation » : repart de zéro. */
  z.object({ type: z.literal('restart') }).strict(),
]);
export type OnboardingAction = z.infer<typeof onboardingActionSchema>;

function sortSteps(steps: Iterable<OnboardingStep>): OnboardingStep[] {
  const set = new Set(steps);
  return ONBOARDING_STEPS.filter((s) => set.has(s));
}

/**
 * Transition d'état. Pure : `now` est fourni par l'appelant. Hors statut `pending`, seules les actions
 * `restart` (et `dismiss` depuis `pending`) ont un effet : un onglet resté ouvert ne peut pas rouvrir
 * ni modifier un assistant terminé.
 */
export function reduceOnboarding(
  state: OnboardingState,
  action: OnboardingAction,
  now: string,
): OnboardingState {
  if (action.type === 'restart') {
    return { status: 'pending', step: null, skipped: [], startedAt: now, completedAt: null };
  }
  if (state.status !== 'pending') return state;
  switch (action.type) {
    case 'goto':
      return { ...state, step: action.step };
    case 'advance':
      return {
        ...state,
        step: action.to,
        skipped: sortSteps(state.skipped.filter((s) => s !== action.from)),
      };
    case 'skip':
      return { ...state, step: action.to, skipped: sortSteps([...state.skipped, action.from]) };
    case 'complete':
      return { ...state, status: 'completed', step: 'done', completedAt: now };
    case 'dismiss':
      return { ...state, status: 'dismissed', completedAt: now };
  }
}

/* ------------------------- Étapes visibles et détection ------------------------- */

/** Ce que le web sait de l'instance et du compte (statuts ED, Google, compte). */
export interface OnboardingContext {
  /** `/api/auth/config` : la liaison École Directe est disponible sur cette instance. */
  edServerEnabled: boolean;
  edLinked: boolean;
  /** `/api/auth/config` : l'intégration Pronote (facultative) est disponible sur cette instance. */
  pronoteEnabled?: boolean;
  pronoteLinked?: boolean;
  /** `/api/google/status` : Google est configuré sur cette instance. */
  googleEnabled: boolean;
  googleCalendar: boolean;
  googleGmail: boolean;
  /** Faux quand `DISABLE_GMAIL` est défini : l'étape Google ne demande alors que l'Agenda. */
  googleGmailEnabled?: boolean;
}

/**
 * Étapes affichées pour ce contexte. Une étape sans objet est retirée : l'étape scolaire (École Directe
 * ou Pronote) si l'instance ne propose ni l'un ni l'autre (et qu'aucune liaison n'existe), Google s'il n'est
 * pas configuré.
 */
export function visibleSteps(ctx: OnboardingContext): OnboardingStep[] {
  return ONBOARDING_STEPS.filter((step) => {
    switch (step) {
      case 'ed':
        return (
          ctx.edServerEnabled || ctx.edLinked || Boolean(ctx.pronoteEnabled || ctx.pronoteLinked)
        );
      case 'google':
        return ctx.googleEnabled;
      default:
        return true;
    }
  });
}

function indexOfStep(step: OnboardingStep): number {
  return ONBOARDING_STEPS.indexOf(step);
}

/** Étape à afficher : l'étape atteinte, ou la première visible qui la suit si elle n'est plus visible. */
export function resolveStep(
  step: OnboardingStep | null,
  visible: readonly OnboardingStep[],
): OnboardingStep {
  const first = visible[0] ?? 'welcome';
  if (!step) return first;
  const from = indexOfStep(step);
  return visible.find((s) => indexOfStep(s) >= from) ?? visible[visible.length - 1] ?? first;
}

/** Étape visible suivante, ou `null` après la dernière. */
export function nextStep(
  visible: readonly OnboardingStep[],
  current: OnboardingStep,
): OnboardingStep | null {
  const from = indexOfStep(current);
  return visible.find((s) => indexOfStep(s) > from) ?? null;
}

/** Étape visible précédente, ou `null` avant la première. */
export function prevStep(
  visible: readonly OnboardingStep[],
  current: OnboardingStep,
): OnboardingStep | null {
  const from = indexOfStep(current);
  return [...visible].reverse().find((s) => indexOfStep(s) < from) ?? null;
}

/** `done` : faite ; `partial` : à moitié (Google : un service sur deux) ; `skipped` ; `todo`. */
export type StepStatus = 'done' | 'partial' | 'skipped' | 'todo';

/**
 * Détection automatique des étapes déjà faites (liaison ED, Google). Pour les autres étapes
 * (bienvenue, préférences, tour), elles sont faites quand on les a dépassées sans les passer.
 */
export function stepStatus(
  step: OnboardingStep,
  state: Pick<OnboardingState, 'step' | 'skipped'>,
  ctx: OnboardingContext,
  visible: readonly OnboardingStep[] = visibleSteps(ctx),
): StepStatus {
  switch (step) {
    case 'ed':
      if (ctx.edLinked || ctx.pronoteLinked) return 'done';
      break;
    case 'google':
      if (ctx.googleCalendar && (ctx.googleGmail || ctx.googleGmailEnabled === false))
        return 'done';
      if (ctx.googleCalendar || ctx.googleGmail) return 'partial';
      break;
  }
  if (state.skipped.includes(step)) return 'skipped';
  const current = resolveStep(state.step, visible);
  return indexOfStep(step) < indexOfStep(current) ? 'done' : 'todo';
}

/* ------------------------------ Page d'accueil ------------------------------ */

export const HOME_PAGES = [
  'dashboard',
  'homeworks',
  'agenda',
  'grades',
  'messaging',
  'gmail',
] as const;
export type HomePage = (typeof HOME_PAGES)[number];
export const DEFAULT_HOME_PAGE: HomePage = 'dashboard';

export const homePageSchema = z.enum(HOME_PAGES);
export const preferencesSchema = z
  .object({ homePage: homePageSchema, goalMaxGrade: goalMaxGradeSchema })
  .partial()
  .strict()
  .refine((p) => Object.keys(p).length > 0, 'Aucun réglage à enregistrer');
export type PreferencesInput = z.infer<typeof preferencesSchema>;

export interface HomePageContext {
  edLinked: boolean;
  googleGmail: boolean;
}

/** Pages d'accueil possibles : Notes et Messagerie demandent École Directe, Gmail demande Google. */
export function availableHomePages(ctx: HomePageContext): HomePage[] {
  return HOME_PAGES.filter((p) => {
    if (p === 'grades' || p === 'messaging') return ctx.edLinked;
    if (p === 'gmail') return ctx.googleGmail;
    return true;
  });
}

/** Page d'accueil effective : celle choisie si elle est disponible, sinon le tableau de bord. */
export function resolveHomePage(homePage: HomePage, ctx: HomePageContext): HomePage {
  return availableHomePages(ctx).includes(homePage) ? homePage : DEFAULT_HOME_PAGE;
}
