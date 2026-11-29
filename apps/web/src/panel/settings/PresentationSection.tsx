/**
 * Section « Présentation et préférences » des Paramètres : densité de l'interface (par appareil), page d'accueil
 * (par compte), et relance de la présentation de première connexion.
 */
import { useId, useState } from 'react';
import { availableHomePages } from '@panel/shared';
import type { HomePage } from '@panel/shared';
import { api } from '../../api';
import { Button, CheckBox, DropDownMenu, SegmentedControl } from '../../edp/components';
import { DENSITIES, DENSITY_LABEL, toDensity } from '../../edp/density';
import { useEdp } from '../../edp/EdpProvider';
import { useSession } from '../../session';
import { useIntegrations } from '../AppShell';
import { HOME_PAGE_LABEL, effectiveHomePage, homePageContext } from '../homePage';
import { useOnboardingActions } from '../onboarding/useOnboardingActions';
import { useTour } from '../onboarding/TourContext';
import { useAction } from '../ui';

export function PresentationSection() {
  const { user, ed, google } = useIntegrations();
  const { updateUser } = useSession();
  const settings = useEdp().useUserSettings();
  const sendOnboarding = useOnboardingActions();
  const tour = useTour();
  const uid = useId();
  const home = useAction();
  const restart = useAction();
  const [homeOk, setHomeOk] = useState<string | null>(null);

  const pages = availableHomePages(homePageContext(ed, google));
  const selectedHome = effectiveHomePage(user.homePage, ed, google);
  const density = toDensity(settings.get('displayDensity'));

  return (
    <>
      <div className="setting" id="display-density">
        <div className="setting-label">
          <span>Densité de l’interface</span>
        </div>
        <SegmentedControl
          id={`${uid}-density`}
          segments={[...DENSITIES]}
          displayedSegments={DENSITIES.map((d) => DENSITY_LABEL[d])}
          selected={density}
          onChange={(value: string) => settings.set('displayDensity', value)}
          fieldsetName="display-density"
        />
      </div>

      {window.matchMedia?.('(any-pointer: coarse)').matches && (
        <div className="setting" id="touch-gestures">
          <CheckBox
            id="touch-gestures-input"
            label="Glisser une carte vers la droite pour la marquer faite"
            checked={settings.get('touchGestures') !== false}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
              settings.set('touchGestures', e.target.checked)
            }
          />
          <span className="panel-muted">
            La case à cocher reste disponible. Réglage propre à cet appareil.
          </span>
        </div>
      )}

      <div className="setting" id="home-page">
        <div className="setting-label">
          <span>Page d’accueil</span>
        </div>
        <DropDownMenu
          id={`${uid}-home`}
          name="home-page"
          options={pages}
          displayedOptions={pages.map((p) => HOME_PAGE_LABEL[p])}
          selected={selectedHome}
          onChange={(value: HomePage) => {
            if (value === selectedHome) return;
            setHomeOk(null);
            void home.run(async () => {
              await api.patch('/api/account/preferences', { homePage: value });
              updateUser({ homePage: value });
              setHomeOk('Page d’accueil enregistrée.');
            });
          }}
        />
        {home.error && <p className="panel-form-error">{home.error}</p>}
        {homeOk && !home.error && (
          <p className="panel-form-ok" role="status">
            {homeOk}
          </p>
        )}
      </div>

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
