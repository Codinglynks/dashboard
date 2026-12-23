/**
 * Paramètres › Général : page d'accueil (par compte), barème, fenêtres et animations d'EDP (balisage de
 * Settings.jsx), gestes tactiles, et relance de la présentation de première connexion.
 */
import { useEffect, useRef, useState } from 'react';
import { DEFAULT_GOAL_MAX_GRADE, availableHomePages } from '@panel/shared';
import type { HomePage } from '@panel/shared';
import { api } from '../../api';
import { Button, CheckBox, DropDownMenu, NumberInput } from '../../edp/components';
import { useEdp } from '../../edp/EdpProvider';
import { useSession } from '../../session';
import { loadConfetti } from '../../vendor/edp/utils/vendorLibs';
import { applyZoom, getZoomedBoudingClientRect } from '../../vendor/edp/utils/zoom';
import { useIntegrations } from '../AppShell';
import { HOME_PAGE_LABEL, effectiveHomePage, homePageContext } from '../homePage';
import { useOnboardingActions } from '../onboarding/useOnboardingActions';
import { useTour } from '../onboarding/TourContext';
import { useAction } from '../ui';
import { Message } from './SecurityForms';
import { SubHeading } from './SettingsParts';

type CheckEvent = React.ChangeEvent<HTMLInputElement>;

/** Confettis d'EDP, lancés depuis la case cochée. */
async function confettiAnimation(checkbox: HTMLElement) {
  const bounds = getZoomedBoudingClientRect(checkbox.getBoundingClientRect());
  const confetti = await loadConfetti();
  void confetti?.({
    particleCount: 40,
    spread: 70,
    origin: {
      x: (bounds.left + 30 / 2) / applyZoom(window.innerWidth),
      y: (bounds.top + 30 / 2) / applyZoom(window.innerHeight),
    },
  });
}

function HomePageSetting() {
  const { user, ed, google } = useIntegrations();
  const { updateUser } = useSession();
  const home = useAction();
  const [ok, setOk] = useState<string | null>(null);
  const pages = availableHomePages(homePageContext(ed, google));
  const selected = effectiveHomePage(user.homePage, ed, google);

  return (
    <div className="setting" id="home-page">
      <div className="setting-label">
        <span>Page d’accueil</span>
      </div>
      <DropDownMenu
        id="home-page-dd"
        name="home-page"
        options={pages}
        displayedOptions={pages.map((p) => HOME_PAGE_LABEL[p])}
        selected={selected}
        onChange={(value: HomePage) => {
          if (value === selected) return;
          setOk(null);
          void home.run(async () => {
            await api.patch('/api/account/preferences', { homePage: value });
            updateUser({ homePage: value });
            setOk('Page d’accueil enregistrée.');
          });
        }}
      />
      <Message error={home.error} ok={ok} />
    </div>
  );
}

function GoalMaxGradeSetting() {
  const { user } = useIntegrations();
  const { updateUser } = useSession();
  const [value, setValue] = useState(user.goalMaxGrade ?? DEFAULT_GOAL_MAX_GRADE);
  const save = useAction();
  const pending = useRef<{ timer: number; send: () => void } | null>(null);

  // Page quittée juste après la saisie : le réglage est enregistré tout de suite.
  useEffect(() => () => pending.current?.send(), []);

  const change = (goalMaxGrade: number) => {
    setValue(goalMaxGrade);
    if (pending.current) clearTimeout(pending.current.timer);
    pending.current = null;
    if (!(goalMaxGrade >= 1)) return;
    const send = () => {
      if (pending.current) clearTimeout(pending.current.timer);
      pending.current = null;
      void save.run(async () => {
        await api.patch('/api/account/preferences', { goalMaxGrade });
        updateUser({ goalMaxGrade });
      });
    };
    pending.current = { timer: window.setTimeout(send, 500), send };
  };

  return (
    <div className="setting" id="goal-max-grade">
      <div className="panel-connection-text">
        <span>Répartir un objectif sur plusieurs contrôles au-dessus de</span>
        <span className="panel-muted">
          Note sur 20. Si l’objectif est aussi haut, il est réparti seulement quand un contrôle ne
          suffit pas.
        </span>
      </div>
      <NumberInput
        min={1}
        max={20}
        aria-label="Note maximale à viser, sur 20"
        inputMode="decimal"
        value={value}
        onChange={change}
      />
      <Message error={save.error} ok={null} />
    </div>
  );
}

function PresentationSettings() {
  const sendOnboarding = useOnboardingActions();
  const tour = useTour();
  const restart = useAction();

  return (
    <>
      <div className="setting panel-connection" id="replay-presentation">
        <div className="panel-connection-text">
          <span>Revoir la présentation de Panel</span>
          <span className="panel-muted">
            Bienvenue, connexions, préférences et visite guidée, depuis le début.
          </span>
        </div>
        <Button
          state={restart.busy ? 'submitting' : ''}
          onClick={() => void restart.run(() => sendOnboarding({ type: 'restart' }))}
        >
          Revoir la présentation
        </Button>
        {restart.error && <p className="panel-form-error">{restart.error}</p>}
      </div>

      <div className="setting panel-connection" id="replay-tour">
        <div className="panel-connection-text">
          <span>Revoir la visite guidée</span>
          <span className="panel-muted">
            Les bulles sur le Cahier de texte, l’Agenda et les raccourcis clavier, sans toucher à
            vos réglages.
          </span>
        </div>
        <Button disabled={!tour.start} onClick={() => tour.start?.()}>
          Revoir le tour
        </Button>
      </div>
    </>
  );
}

export function GeneralSection() {
  const settings = useEdp().useUserSettings();
  const gradeScale = settings.object('gradeScale');

  useEffect(() => {
    void loadConfetti();
  }, []);

  return (
    <>
      <HomePageSetting />

      <div className="setting" id="grade-scale">
        <CheckBox
          id="grade-scale-cb"
          label={<span>Tous les barèmes sur</span>}
          checked={!!settings.get('isGradeScaleEnabled')}
          onChange={() => {
            const enabled = !settings.get('isGradeScaleEnabled');
            if (enabled) settings.set('gradeScale', settings.get('gradeScale') || 20);
            settings.set('isGradeScaleEnabled', enabled);
          }}
        />
        <NumberInput
          min={gradeScale.min}
          max={gradeScale.max}
          value={settings.get('gradeScale')}
          onChange={(value: string) => {
            if (settings.get('gradeScale') !== value) {
              settings.set('isGradeScaleEnabled', !!parseInt(value));
            }
            settings.set('gradeScale', value);
          }}
          active={settings.get('isGradeScaleEnabled')}
        />
      </div>

      <GoalMaxGradeSetting />

      {window.matchMedia?.('(any-pointer: coarse)').matches && (
        <div className="setting" id="touch-gestures">
          <CheckBox
            id="touch-gestures-input"
            label="Glisser une carte vers la droite pour la marquer faite"
            checked={settings.get('touchGestures') !== false}
            onChange={(e: CheckEvent) => settings.set('touchGestures', e.target.checked)}
          />
          <span className="panel-muted">
            La case à cocher reste disponible. Réglage propre à cet appareil.
          </span>
        </div>
      )}

      <SubHeading>Fenêtres</SubHeading>
      <div className="setting" id="allow-windows-arrangement">
        <CheckBox
          id="allow-windows-arrangement-cb"
          label={<span>Permettre le réarrangement des fenêtres</span>}
          checked={settings.get('allowWindowsArrangement')}
          onChange={(e: CheckEvent) => settings.set('allowWindowsArrangement', e.target.checked)}
        />
      </div>
      <div className="setting" id="reset-windows-layouts">
        <span>Réinitialiser l'agencement des fenêtres</span>
        <Button onClick={() => settings.set('windowArrangement', [])}>Réinitialiser</Button>
      </div>

      <SubHeading>Animations</SubHeading>
      <div className="setting" id="party-mode">
        <CheckBox
          id="party-mode-cb"
          label={<span>Activer le mode festif 🎉</span>}
          checked={settings.get('isPartyModeEnabled')}
          onChange={(e: CheckEvent) => {
            settings.set('isPartyModeEnabled', e.target.checked);
            if (e.target.checked) void confettiAnimation(e.target);
          }}
        />
      </div>
      <div className="setting" id="period-event">
        <CheckBox
          id="period-event-cb"
          label={<span>Activer les thèmes saisonniers ✨</span>}
          checked={settings.get('isPeriodEventEnabled')}
          onChange={(e: CheckEvent) => {
            settings.set('isPeriodEventEnabled', e.target.checked);
            if (e.target.checked) void confettiAnimation(e.target);
          }}
        />
      </div>

      <SubHeading>Présentation</SubHeading>
      <PresentationSettings />
    </>
  );
}
