/** Paramètres › Avancé : réglages avancés d'EDP (balisage de Settings.jsx). */
import { Button, CheckBox, InfoButton, NumberInput, RefreshIcon } from '../../edp/components';
import { useEdp } from '../../edp/EdpProvider';
import { getCurrentSchoolYear } from '../../vendor/edp/utils/date';

type CheckEvent = React.ChangeEvent<HTMLInputElement>;

export function AdvancedSection() {
  const { useUserSettings, isStandaloneApp, refreshApp } = useEdp();
  const settings = useUserSettings();
  const schoolYear = settings.get('schoolYear') as [number, number];
  const maxSchoolYear = getCurrentSchoolYear();

  const changeSchoolYear = (start: number) => {
    settings.set('isSchoolYearEnabled', true);
    refreshApp();
    settings.set('schoolYear', [start, start + 1]);
  };

  return (
    <>
      <div className="setting" id="streamer-mode">
        <div className="setting-label">
          <CheckBox
            id="streamer-mode-cb"
            label={<span>Activer le mode streamer (bêta)</span>}
            checked={settings.get('isStreamerModeEnabled')}
            onChange={(e: CheckEvent) => settings.set('isStreamerModeEnabled', e.target.checked)}
          />
          <InfoButton className="setting-tooltip">
            Anonymise les informations sensibles. Les données scolaires seront tout de même
            affichées. (Bêta : certaines informations qui devraient être masquées ne le seront
            peut-être pas.)
          </InfoButton>
        </div>
      </div>

      <div className="setting" id="school-year">
        <div className="setting-label">
          <CheckBox
            id="school-year-cb"
            label={<span>Année scolaire (expérimental) </span>}
            checked={settings.get('isSchoolYearEnabled')}
            onChange={(e: CheckEvent) => {
              settings.set('isSchoolYearEnabled', e.target.checked);
              refreshApp();
            }}
          />
          <InfoButton className="school-year">
            Expérimental : permet d'obtenir les informations des années scolaires précédentes. Nous
            tentons de reconstruire les données perdues mais ne garantissons pas la véracité totale
            des informations
          </InfoButton>
        </div>
        <div id="shool-year-ni">
          <NumberInput
            min={1999}
            max={maxSchoolYear[0]}
            value={schoolYear[0]}
            onChange={(value: string) => changeSchoolYear(parseInt(value))}
            active={settings.get('isSchoolYearEnabled')}
            displayArrowsControllers={false}
          />
          <span className="separator"> - </span>
          <NumberInput
            min={1999}
            max={maxSchoolYear[1]}
            value={schoolYear[1]}
            onChange={(value: string) => changeSchoolYear(parseInt(value) - 1)}
            active={settings.get('isSchoolYearEnabled')}
            displayArrowsControllers={false}
          />
        </div>
      </div>

      <div className="setting" id="clear-local-storage">
        <div className="setting-label">
          <span>Nettoyer le localStorage et le sessionStorage</span>
          <InfoButton className="setting-tooltip">
            Efface les préférences d'affichage de Panel stockées sur votre appareil. Si vous
            rencontrez un problème d'affichage, cela pourrait le résoudre. Votre session et vos
            données ne sont pas touchées.
          </InfoButton>
        </div>
        <div>
          <Button
            onClick={() => {
              try {
                localStorage.clear();
                sessionStorage.clear();
              } catch {
                /* stockage indisponible */
              }
            }}
          >
            Nettoyer
          </Button>
          <Button
            onClick={() => location.reload()}
            title="Rafraîchir la page"
            className="refresh-button"
          >
            <RefreshIcon />
          </Button>
        </div>
      </div>

      {/^((?!chrome|android).)*safari/i.test(navigator.userAgent) && isStandaloneApp && (
        <div className="setting" id="refresh-user-data">
          <Button onClick={refreshApp}>Rafraîchir les informations</Button>
        </div>
      )}
    </>
  );
}
