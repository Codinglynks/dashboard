/**
 * Assistant de première connexion : page plein écran (cadre de la page de connexion d'EDP) affichée par
 * `OnboardingGate` tant que l'état de la personne est « en cours ». L'étape atteinte, les étapes passées et le
 * statut sont enregistrés par l'API à chaque changement : fermer l'onglet puis revenir reprend là où on s'était arrêté.
 *
 * Accessibilité : le focus va sur le titre de l'étape à chaque changement, une région `aria-live` annonce
 * « Étape n sur m », tout se fait au clavier (Tab, Entrée), la liste de progression indique l'étape courante.
 */
import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { nextStep, prevStep, resolveStep, stepStatus, visibleSteps } from '@panel/shared';
import type { OnboardingStep } from '@panel/shared';
import { Button } from '../../edp/components';
import { useEdp } from '../../edp/EdpProvider';
import { useIntegrations } from '../AppShell';
import { FullPageLoading } from '../auth/LoginPage';
import { effectiveHomePage } from '../homePage';
import { useSession } from '../../session';
import { useAction } from '../ui';
import { STATUS_LABEL, STEP_TITLE } from './labels';
import { OnboardingFrame } from './OnboardingFrame';
import {
  DoneStep,
  EdStep,
  GoogleStep,
  PreferencesStep,
  SecurityStep,
  TourStep,
  WelcomeStep,
} from './OnboardingSteps';
import { buildRecap } from './recap';
import { useTour } from './TourContext';
import { useOnboardingActions } from './useOnboardingActions';
import { useOnboardingContext } from './useOnboardingContext';

/** Étapes qu'on peut passer sans rien faire (les autres : « Suivant » suffit, il n'y a rien d'obligatoire). */
const SKIPPABLE: OnboardingStep[] = ['ed', 'google', 'security', 'tour'];

export function OnboardingWizard() {
  const { user, ed, google } = useIntegrations();
  const { logout } = useSession();
  const navigate = useNavigate();
  const edp = useEdp();
  const send = useOnboardingActions();
  const tour = useTour();
  const { ctx, account, loading, reloadAccount } = useOnboardingContext();
  const action = useAction();
  const frameRef = useRef<HTMLDivElement>(null);

  const state = user.onboarding;
  const visible = visibleSteps(ctx);
  const current = resolveStep(state.step, visible);
  const index = Math.max(0, visible.indexOf(current));
  const previous = prevStep(visible, current);
  const following = nextStep(visible, current);
  const status = stepStatus(current, state, ctx, visible);
  const home = effectiveHomePage(user.homePage, ed, google);
  const homePath = `/app/${edp.activeAccount}/${home}`;

  // Focus sur le titre de l'étape, à l'arrivée et à chaque changement.
  useEffect(() => {
    if (loading) return;
    frameRef.current?.querySelector<HTMLElement>('#onboarding-title')?.focus();
  }, [current, loading]);

  if (loading) return <FullPageLoading />;

  const finish = async (path: string) => {
    await send({ type: 'complete' });
    navigate(path, { replace: true });
  };
  const advance = () =>
    action.run(async () => {
      if (!following) return finish(homePath);
      await send({ type: 'advance', from: current, to: following });
    });
  const skip = () =>
    action.run(async () => {
      if (!following) return finish(homePath);
      await send({ type: 'skip', from: current, to: following });
    });
  const back = () =>
    action.run(async () => previous && (await send({ type: 'goto', step: previous })));
  const quit = () => action.run(() => send({ type: 'dismiss' }));
  const startTour = () => {
    if (!tour.start || !following) return;
    // À la fin de la visite (terminée ou interrompue), on revient à l'assistant, à l'étape suivante.
    tour.start((completed) => {
      void action.run(() =>
        send(
          completed
            ? { type: 'advance', from: 'tour', to: following }
            : { type: 'skip', from: 'tour', to: following },
        ),
      );
    });
  };

  const isLast = current === 'done';
  const primaryLabel = isLast
    ? 'Terminer'
    : current === 'welcome'
      ? 'Commencer'
      : current === 'tour' && tour.start
        ? 'Faire le tour'
        : 'Suivant';
  const showSkip = SKIPPABLE.includes(current) && status !== 'done' && status !== 'partial';
  // Étapes à détecter (ED, Google, TOTP) : sans l'avoir faite, « Passer » remplace « Suivant ».
  const showNext = !showSkip || (current === 'tour' && Boolean(tour.start));

  return (
    <OnboardingFrame
      ref={frameRef}
      title={STEP_TITLE[current]}
      info="Cette présentation configure Panel en quelques étapes. Vous pouvez passer chacune d’elles et la relancer depuis les Paramètres."
    >
      <div className="panel-visually-hidden" role="status" aria-live="polite">
        {`Étape ${index + 1} sur ${visible.length} : ${STEP_TITLE[current]}`}
      </div>

      <nav aria-label="Progression de la présentation">
        <ol className="panel-onboarding-progress">
          {visible.map((step, i) => {
            const s = stepStatus(step, state, ctx, visible);
            return (
              <li
                key={step}
                className={`${step === current ? 'current ' : ''}${s}`}
                aria-current={step === current ? 'step' : undefined}
              >
                <span className="panel-visually-hidden">
                  {`Étape ${i + 1} : ${STEP_TITLE[step]}, ${step === current ? 'en cours' : STATUS_LABEL[s]}`}
                </span>
              </li>
            );
          })}
        </ol>
      </nav>
      <p className="panel-onboarding-count" aria-hidden="true">
        Étape {index + 1} sur {visible.length}
      </p>

      <div className="panel-onboarding-body">
        {current === 'welcome' && <WelcomeStep />}
        {current === 'ed' && <EdStep />}
        {current === 'google' && <GoogleStep />}
        {current === 'preferences' && <PreferencesStep />}
        {current === 'security' && <SecurityStep account={account} onChange={reloadAccount} />}
        {current === 'tour' && <TourStep available={Boolean(tour.start)} />}
        {current === 'done' && (
          <DoneStep
            items={buildRecap(state, ctx, visible)}
            onOpenSettings={(hash) =>
              void action.run(() => finish(`/app/${edp.activeAccount}/settings#${hash}`))
            }
          />
        )}
        {action.error && (
          <p className="panel-form-error" role="alert">
            {action.error}
          </p>
        )}
      </div>

      <div className="panel-onboarding-nav">
        <Button
          className="panel-onboarding-prev"
          disabled={!previous || action.busy}
          onClick={() => void back()}
        >
          Précédent
        </Button>
        <div className="panel-onboarding-nav-main">
          {showSkip && (
            <Button disabled={action.busy} onClick={() => void skip()}>
              Passer
            </Button>
          )}
          {showNext && (
            <Button
              className="panel-onboarding-primary"
              state={action.busy ? 'submitting' : ''}
              onClick={() => (current === 'tour' && tour.start ? startTour() : void advance())}
            >
              {primaryLabel}
            </Button>
          )}
        </div>
      </div>

      <div className="panel-onboarding-footer">
        {!isLast && (
          <button type="button" className="panel-onboarding-link" onClick={() => void quit()}>
            Quitter la présentation
          </button>
        )}
        <button type="button" className="panel-onboarding-link" onClick={() => void logout()}>
          Se déconnecter
        </button>
      </div>
    </OnboardingFrame>
  );
}
