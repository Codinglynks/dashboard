/**
 * Compte : page Compte d'EDP (profil, documents administratifs, vie scolaire) et cadres du panel :
 * méthodes de connexion rattachées au compte Panel, et « À propos » (licence de l'interface).
 */
import edpLicense from '../../vendor/edp/LICENSE.md?raw';
import type { ComponentType } from 'react';
import { Link } from 'react-router-dom';
import type { AccountInfo, IdentityInfo } from '@panel/shared';
import { api } from '../../api';
import { useEdp } from '../../edp/EdpProvider';
import { Button } from '../../edp/components';
import VAccount from '../../vendor/edp/components/app/Account/Account';
import { fmtDateTime } from '../../format';
import { useIntegrations } from '../AppShell';
import { useConfirm } from '../ConfirmPopUp';
import { PanelError, PanelLoading, useAction, useLoad } from '../ui';
import { PrivacyLink } from '../PrivacyLink';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Account = VAccount as ComponentType<any>;

const PROVIDER_LABEL: Record<IdentityInfo['provider'], string> = {
  password: 'Identifiant et mot de passe',
  google: 'Google',
  ecoledirecte: 'École Directe',
};

/** Dépôt de l'interface d'origine (lien de crédit, ouvert seulement au clic). */
const EDP_REPOSITORY = 'https://github.com/Magic-Fish-Labs/Ecole-Directe-Plus';

/** Paragraphes de la licence d'EDP, sans les retours à la ligne du fichier (lisible sur mobile). */
const EDP_LICENSE = edpLicense
  .trim()
  .split(/\n\s*\n/)
  .map((paragraph) => paragraph.replace(/\s*\n\s*/g, ' '));

function LoginMethods() {
  const { config } = useIntegrations();
  const account = useLoad(() => api.get<AccountInfo>('/api/account'));
  const action = useAction();
  const { confirm, confirmPopUp } = useConfirm();
  const a = account.data;

  return (
    <section className="frame panel-frame" id="login-methods">
      <h2 className="frame-heading">Méthodes de connexion</h2>
      {account.loading && !a ? (
        <PanelLoading />
      ) : account.error || !a ? (
        <PanelError error={account.error} onRetry={() => void account.reload()} />
      ) : (
        <>
          <p className="panel-muted">
            Toutes ces méthodes ouvrent le même compte Panel. Seules les méthodes rattachées
            permettent de se connecter.
          </p>
          <ul className="panel-identities">
            {a.identities.map((i) => (
              <li key={i.id} className="panel-identity">
                <div>
                  <strong>{PROVIDER_LABEL[i.provider]}</strong>
                  <span className="panel-muted">
                    {i.label ? `${i.label} · ` : ''}ajoutée le {fmtDateTime(i.createdAt)}
                  </span>
                </div>
                <Button
                  className="panel-danger-button"
                  disabled={a.identities.length <= 1 || action.busy}
                  onClick={async () => {
                    if (
                      !(await confirm(
                        `Détacher « ${PROVIDER_LABEL[i.provider]} » de votre compte ?`,
                        { confirmLabel: 'Détacher', danger: true },
                      ))
                    ) {
                      return;
                    }
                    void action.run(async () => {
                      await api.del(`/api/account/identities/${i.id}`);
                      await account.reload();
                    });
                  }}
                >
                  Détacher
                </Button>
              </li>
            ))}
          </ul>
          {action.error && <p className="panel-form-error">{action.error}</p>}
          <div className="panel-pop-up-buttons panel-left">
            {config.googleEnabled && !a.identities.some((i) => i.provider === 'google') && (
              <Button
                disabled={action.busy}
                onClick={() =>
                  void action.run(async () => {
                    const { url } = await api.post<{ url: string }>('/api/google/connect', {
                      feature: null,
                    });
                    window.location.assign(url);
                  })
                }
              >
                Rattacher Google
              </Button>
            )}
            {!a.identities.some((i) => i.provider === 'ecoledirecte') && config.edServerEnabled && (
              <Link className="button" to="../settings#connexions">
                Rattacher École Directe
              </Link>
            )}
            <Link className="button" to="../settings#securite">
              Mot de passe et double authentification
            </Link>
          </div>
        </>
      )}
      {confirmPopUp}
    </section>
  );
}

function About() {
  return (
    <section className="frame panel-frame" id="a-propos">
      <h2 className="frame-heading">À propos</h2>
      <p>
        <strong>Panel</strong> regroupe vos tâches, votre agenda Google, vos mails et vos données
        École Directe. Service non affilié à Aplim (éditeur d’École Directe).
      </p>
      <p className="panel-credit">
        Interface basée sur{' '}
        <a href={EDP_REPOSITORY} target="_blank" rel="noopener noreferrer">
          Ecole Directe Plus
        </a>{' '}
        (licence MIT, Copyright (c) 2024 Magic-Fish), adaptée pour Panel. Panel n’est ni Ecole
        Directe Plus, ni affilié à ses auteurs.
      </p>
      <p>
        Pour savoir quelles données sont traitées et comment les contrôler, consultez la{' '}
        <PrivacyLink>politique de confidentialité</PrivacyLink>.
      </p>
      <p className="panel-muted">
        Polices : Inter (SIL Open Font License) et Luciole (CC BY 4.0, Laurent Bourcellier et
        Jonathan Perez).
      </p>
      <div className="document-category panel-license">
        <h3>Licence</h3>
        <p>Licence de l’interface d’Ecole Directe Plus, reprise dans Panel :</p>
        <div className="panel-license-text">
          {EDP_LICENSE.map((paragraph, i) => (
            <p key={i}>{paragraph}</p>
          ))}
        </div>
      </div>
    </section>
  );
}

export function AccountPage() {
  const edp = useEdp();
  const { ed } = useIntegrations();
  return (
    <Account
      schoolLife={edp.schoolLife}
      fetchSchoolLife={edp.fetchSchoolLife}
      fetchAdministrativeDocuments={edp.fetchAdministrativeDocuments}
      sortSchoolLife={edp.sortSchoolLife}
      isLoggedIn={edp.isLoggedIn}
      activeAccount={edp.activeAccount}
      edEnabled={Boolean(ed?.linked)}
      panelFrames={
        <>
          <LoginMethods />
          <About />
        </>
      }
    />
  );
}
