/**
 * Page École Directe affichée quand aucun compte École Directe n'est rattaché : une fenêtre d'EDP avec un
 * message clair et un lien vers les paramètres (jamais d'écran vide ou cassé).
 */
import {
  Window,
  WindowContent,
  WindowHeader,
  WindowsContainer,
  WindowsLayout,
} from '../../edp/components';
import { useIntegrations } from '../AppShell';
import { PanelNotice } from '../ui';

export function EdNotLinked({ page, title }: { page: string; title: string }) {
  const { config } = useIntegrations();
  return (
    <div id={`${page}-not-linked`} className="panel-page">
      <WindowsContainer name={`${page}-not-linked`}>
        <WindowsLayout direction="row" ultimateContainer={true}>
          <Window>
            <WindowHeader>
              <h2>{title}</h2>
            </WindowHeader>
            <WindowContent>
              <PanelNotice
                title="École Directe n’est pas rattaché"
                to="../settings#connexions"
                linkLabel={
                  config.edServerEnabled ? 'Rattacher École Directe' : 'Voir les paramètres'
                }
              >
                {config.edServerEnabled
                  ? 'Rattachez votre compte École Directe dans les paramètres pour afficher cette page.'
                  : config.pronoteEnabled
                    ? 'Le relais École Directe n’est pas configuré sur cette instance : rattachez Pronote dans les paramètres pour afficher cette page.'
                    : 'Le relais École Directe n’est pas configuré sur cette instance (ED_API_BASE / ED_RELAY_KEY) : cette page n’est pas disponible.'}
                {config.edServerEnabled &&
                  config.pronoteEnabled &&
                  ' Vous pouvez aussi rattacher Pronote.'}
              </PanelNotice>
            </WindowContent>
          </Window>
        </WindowsLayout>
      </WindowsContainer>
    </div>
  );
}
