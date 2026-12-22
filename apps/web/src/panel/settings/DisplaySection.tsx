/** Paramètres › Affichage : réglages visuels d'EDP (balisage de Settings.jsx) et densité de l'interface. */
import {
  CheckBox,
  DisplayThemeController,
  DropDownMenu,
  InfoButton,
  SegmentedControl,
} from '../../edp/components';
import { DENSITIES, DENSITY_LABEL, toDensity } from '../../edp/density';
import { useEdp } from '../../edp/EdpProvider';

type CheckEvent = React.ChangeEvent<HTMLInputElement>;

const DISPLAY_MODES = ['Qualité', 'Équilibré', 'Performance'];
const DISPLAY_MODE_EFFECTS: [string, string, string, string][] = [
  ['Coins arrondis', 'Oui', 'Oui', 'Non'],
  ['Ombres portées', 'Oui', 'Oui', 'Non'],
  ['Effets graphiques', 'Oui', 'Oui', 'Non'],
  ['Transitions', 'Oui', 'Non', 'Non'],
  ['Animations', 'Oui', 'Non', 'Non'],
];

export function DisplaySection() {
  const { useUserSettings, isTabletLayout } = useEdp();
  const settings = useUserSettings();
  const displayMode = {
    options: settings.object('displayMode').values,
    selected: settings.get('displayMode'),
    onChange: (value: string) => settings.set('displayMode', value),
  };

  return (
    <>
      <div className="setting" id="display-theme">
        <span>Thème d'affichage</span>
        <DisplayThemeController
          id="display-theme-sc"
          selected={settings.get('displayTheme')}
          onChange={(value: string) => settings.set('displayTheme', value)}
          fieldsetName="display-theme"
        />
      </div>

      <div className="setting" id="display-mode">
        <div className="setting-label">
          <span>Mode d'affichage</span>
          <InfoButton className="setting-tooltip display-mode-ib">
            <table id="demo-table">
              <thead>
                <tr>
                  <th></th>
                  {DISPLAY_MODES.map((mode) => (
                    <th className="column-header" key={mode}>
                      {mode}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {DISPLAY_MODE_EFFECTS.map(([effect, ...values]) => (
                  <tr key={effect}>
                    <th className="row-header">{effect}</th>
                    {values.map((value, i) => (
                      <td key={i}>{value}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </InfoButton>
        </div>
        {isTabletLayout ? (
          <DropDownMenu
            id="display-mode-dd"
            name="display-mode-dm"
            options={displayMode.options}
            displayedOptions={DISPLAY_MODES}
            selected={displayMode.selected}
            onChange={displayMode.onChange}
          />
        ) : (
          <SegmentedControl
            id="display-mode-sc"
            segments={displayMode.options}
            displayedSegments={DISPLAY_MODES}
            selected={displayMode.selected}
            onChange={displayMode.onChange}
            fieldsetName="display-mode"
          />
        )}
      </div>

      <div className="setting" id="display-density">
        <div className="setting-label">
          <span>Densité de l’interface</span>
        </div>
        <SegmentedControl
          id="display-density-sc"
          segments={[...DENSITIES]}
          displayedSegments={DENSITIES.map((d) => DENSITY_LABEL[d])}
          selected={toDensity(settings.get('displayDensity'))}
          onChange={(value: string) => settings.set('displayDensity', value)}
          fieldsetName="display-density"
        />
      </div>

      <div className="setting" id="luciole-font">
        <CheckBox
          id="luciole-font-cb"
          label={<span>Police d'écriture optimisée pour les malvoyants (Luciole)</span>}
          checked={settings.get('lucioleFont')}
          onChange={(e: CheckEvent) => settings.set('lucioleFont', e.target.checked)}
        />
      </div>

      <div className="setting">
        <div id="filters">
          <span>Options d'affichage :</span>
          <div id="filters-container">
            <div id="sepia-filter">
              <CheckBox
                id="sepia-filter-cb"
                label={<span>Filtre sepia</span>}
                checked={settings.get('isSepiaEnabled')}
                onChange={(e: CheckEvent) => settings.set('isSepiaEnabled', e.target.checked)}
              />
            </div>
            <div id="high-contrast-filter">
              <CheckBox
                id="high-contrast-filter-cb"
                label={<span>Mode contraste élevé</span>}
                checked={settings.get('isHighContrastEnabled')}
                onChange={(e: CheckEvent) =>
                  settings.set('isHighContrastEnabled', e.target.checked)
                }
              />
            </div>
            <div id="grayscale-filter">
              <CheckBox
                id="grayscale-filter-cb"
                label={<span>Mode Noir et Blanc</span>}
                checked={settings.get('isGrayscaleEnabled')}
                onChange={(e: CheckEvent) => settings.set('isGrayscaleEnabled', e.target.checked)}
              />
            </div>
          </div>
        </div>
      </div>

      <div className="setting" id="photo-blur">
        <CheckBox
          id="photo-blur-cb"
          label={<span>Flouter la photo de profil</span>}
          checked={settings.get('isPhotoBlurEnabled')}
          onChange={(e: CheckEvent) => settings.set('isPhotoBlurEnabled', e.target.checked)}
        />
      </div>

      <p id="important-note">Ces paramètres d'affichage sont propres à cet appareil</p>
    </>
  );
}
