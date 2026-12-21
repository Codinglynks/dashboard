/**
 * Page scolaire affichée quand aucun compte (École Directe ou Pronote) n'est rattaché : une fenêtre d'EDP avec un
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

/** Services scolaires proposés par l'instance : titre, lien et texte du message « rien de rattaché ». */
export function schoolNotice(
  config: { edServerEnabled: boolean; pronoteEnabled?: boolean },
  what: string,
) {
  const ed = config.edServerEnabled;
  const pronote = Boolean(config.pronoteEnabled);
  if (ed && pronote)
    return {
      heading: 'École Directe ou Pronote',
      title: 'Aucun compte scolaire n’est rattaché',
      linkLabel: 'Rattacher un compte',
      text: `Rattachez votre compte École Directe ou Pronote dans les paramètres pour afficher ${what}.`,
    };
  if (ed)
    return {
      heading: 'École Directe',
      title: 'École Directe n’est pas rattaché',
      linkLabel: 'Rattacher École Directe',
      text: `Rattachez votre compte École Directe dans les paramètres pour afficher ${what}.`,
    };
  if (pronote)
    return {
      heading: 'Pronote',
      title: 'Pronote n’est pas rattaché',
      linkLabel: 'Rattacher Pronote',
      text: `Rattachez votre compte Pronote dans les paramètres pour afficher ${what}.`,
    };
  return {
    heading: 'École Directe',
    title: 'École Directe n’est pas rattaché',
    linkLabel: 'Voir les paramètres',
    text: 'Le relais École Directe n’est pas configuré sur cette instance (ED_API_BASE / ED_RELAY_KEY) : cette page n’est pas disponible.',
  };
}

export function EdNotLinked({ page, title }: { page: string; title: string }) {
  const { config } = useIntegrations();
  const notice = schoolNotice(config, 'cette page');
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
                title={notice.title}
                to="../settings#connexions"
                linkLabel={notice.linkLabel}
              >
                {notice.text}
              </PanelNotice>
            </WindowContent>
          </Window>
        </WindowsLayout>
      </WindowsContainer>
    </div>
  );
}
