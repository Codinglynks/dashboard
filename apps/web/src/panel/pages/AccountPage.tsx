/**
 * Compte : page Compte d'EDP (profil et résumé de l'année, documents administratifs, vie scolaire) et cadres du panel :
 * lien vers Paramètres › Compte et sécurité (méthodes de connexion), et « À propos » (licence de l'interface).
 */
import edpLicense from '../../vendor/edp/LICENSE.md?raw';
import type { ComponentType } from 'react';
import { Link } from 'react-router-dom';
import { useEdp } from '../../edp/EdpProvider';
import VAccount from '../../vendor/edp/components/app/Account/Account';
import { ProfileSummary } from '../account/ProfileSummary';
import { useIntegrations } from '../AppShell';
import { PrivacyLink } from '../PrivacyLink';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Account = VAccount as ComponentType<any>;

/** Dépôt de l'interface d'origine (lien de crédit, ouvert seulement au clic). */
const EDP_REPOSITORY = 'https://github.com/Magic-Fish-Labs/Ecole-Directe-Plus';

/** Paragraphes de la licence d'EDP, sans les retours à la ligne du fichier (lisible sur mobile). */
const EDP_LICENSE = edpLicense
  .trim()
  .split(/\n\s*\n/)
  .map((paragraph) => paragraph.replace(/\s*\n\s*/g, ' '));

function LoginMethods() {
  return (
    <section className="frame panel-frame" id="login-methods">
      <h2 className="frame-heading">Méthodes de connexion</h2>
      <p className="panel-muted">
        Les méthodes de connexion, le mot de passe et la double authentification se gèrent dans les
        Paramètres.
      </p>
      <div className="panel-pop-up-buttons panel-left">
        <Link className="button" to="../settings/securite">
          Compte et sécurité
        </Link>
      </div>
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
      profileSummary={ed?.linked ? <ProfileSummary key={edp.activeAccount} /> : null}
      panelFrames={
        <>
          <LoginMethods />
          <About />
        </>
      }
    />
  );
}
