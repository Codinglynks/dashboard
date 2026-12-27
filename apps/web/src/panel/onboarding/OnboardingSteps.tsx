/**
 * Contenu de chaque étape de l'assistant. Chaque étape réutilise un composant existant du panel
 * (EdLinkForm, PronoteLinkForm, DisplayThemeController…) et lit l'état réel (ED ou Pronote lié,
 * Google connecté).
 */
import { useEffect, useId, useState } from 'react';
import type { ReactNode } from 'react';
import { availableHomePages } from '@panel/shared';
import type { GoogleFeature, HomePage, StepStatus } from '@panel/shared';
import { api } from '../../api';
import {
  Button,
  DisplayThemeController,
  DropDownMenu,
  SegmentedControl,
} from '../../edp/components';
import { DENSITIES, DENSITY_LABEL, toDensity } from '../../edp/density';
import { useEdp } from '../../edp/EdpProvider';
import { useSession } from '../../session';
import { EdLinkForm } from '../EdLinkForm';
import { PronoteLinkForm } from '../PronoteLinkForm';
import { useIntegrations } from '../AppShell';
import { HOME_PAGE_LABEL, effectiveHomePage, homePageContext } from '../homePage';
import { useAction } from '../ui';
import { PrivacyLink } from '../PrivacyLink';
import type { SettingsSectionId } from '../settings/sections';
import type { RecapItem } from './recap';
import { GOOGLE_LINK_ON_SITE } from '../native/google';
import { isNativeApp } from '../native/plugins';

function Callout({ kind, children }: { kind: 'ok' | 'warn' | 'info'; children: ReactNode }) {
  return (
    <p className={`panel-onboarding-callout ${kind}`} role={kind === 'warn' ? 'alert' : undefined}>
      {children}
    </p>
  );
}

function Pill({ ok, children }: { ok: boolean | null; children: ReactNode }) {
  return (
    <span className={`panel-status${ok === true ? ' ok' : ok === false ? ' ko' : ''}`}>
      {children}
    </span>
  );
}

/* ------------------------------- 1. Bienvenue ------------------------------- */

export function WelcomeStep() {
  const { user, config } = useIntegrations();
  return (
    <div className="panel-onboarding-step">
      <p>
        Bienvenue, <strong>{user.displayName}</strong>. Panel réunit en un seul endroit votre
        travail à faire et votre emploi du temps :
      </p>
      <ul className="panel-onboarding-points">
        <li>
          le Cahier de texte d’École Directe{config.pronoteEnabled ? ' (ou de Pronote)' : ''} et vos
          propres tâches, côte à côte ;
        </li>
        <li>la planification de ces tâches dans les créneaux libres de votre agenda ;</li>
        <li>vos mails Gmail, qu’un clic transforme en tâche.</li>
      </ul>
      <p className="panel-muted">
        Quelques étapes pour tout configurer. Chacune peut être passée, et la présentation se
        relance à tout moment depuis les Paramètres.
      </p>
      <p className="panel-muted">
        Ce que Panel fait de vos données est expliqué dans la{' '}
        <PrivacyLink>politique de confidentialité</PrivacyLink>.
      </p>
    </div>
  );
}

/* ------------------------- 2. École Directe ou Pronote ------------------------- */

type School = 'ecoledirecte' | 'pronote';
const SCHOOLS: School[] = ['ecoledirecte', 'pronote'];
const SCHOOL_LABEL: Record<School, string> = { ecoledirecte: 'École Directe', pronote: 'Pronote' };

export function EdStep() {
  const { edAccount: ed, pronote, config, reloadEd } = useIntegrations();
  const uid = useId();
  const edAvailable = config.edServerEnabled;
  const pronoteAvailable = Boolean(config.pronoteEnabled);
  const [school, setSchool] = useState<School>(
    edAvailable || !pronoteAvailable ? 'ecoledirecte' : 'pronote',
  );
  if (ed?.linked && !ed.needsReauth) {
    return (
      <div className="panel-onboarding-step">
        <Callout kind="ok">
          École Directe est déjà lié{ed.displayName ? ` (${ed.displayName})` : ''}. Rien à faire
          ici.
        </Callout>
      </div>
    );
  }
  if (pronote?.linked && !pronote.needsReauth) {
    return (
      <div className="panel-onboarding-step">
        <Callout kind="ok">
          Pronote est déjà rattaché{pronote.displayName ? ` (${pronote.displayName})` : ''}. Rien à
          faire ici.
        </Callout>
      </div>
    );
  }
  if (!edAvailable && !pronoteAvailable) {
    return (
      <div className="panel-onboarding-step">
        <Callout kind="info">
          La liaison avec École Directe n’est pas disponible sur cette instance. Le reste de Panel
          fonctionne normalement.
        </Callout>
      </div>
    );
  }
  const shown: School = !edAvailable ? 'pronote' : !pronoteAvailable ? 'ecoledirecte' : school;
  return (
    <div className="panel-onboarding-step">
      <p>
        {edAvailable && pronoteAvailable
          ? 'Liez le compte qu’utilise votre établissement, École Directe ou Pronote, pour retrouver vos devoirs, vos notes et vos messages dans Panel.'
          : `Liez votre compte ${SCHOOL_LABEL[shown]} pour retrouver vos devoirs, vos notes et vos messages dans Panel.`}{' '}
        {shown === 'ecoledirecte' &&
          'Si École Directe demande une double authentification, la question s’affichera ici.'}
      </p>
      {edAvailable && pronoteAvailable && (
        <div className="setting" id="onboarding-school">
          <div className="setting-label">
            <span>Votre établissement utilise</span>
          </div>
          <SegmentedControl
            id={`${uid}-school`}
            fieldsetName="onboarding-school"
            segments={SCHOOLS}
            displayedSegments={SCHOOLS.map((s) => SCHOOL_LABEL[s])}
            selected={shown}
            onChange={(value: string) => setSchool(value as School)}
          />
        </div>
      )}
      {shown === 'ecoledirecte' && ed?.linked && ed.needsReauth && (
        <Callout kind="warn">La connexion à École Directe a expiré : reconnectez-vous.</Callout>
      )}
      {shown === 'pronote' && pronote?.linked && pronote.needsReauth && (
        <Callout kind="warn">La session Pronote a expiré : reconnectez-vous.</Callout>
      )}
      <div className="panel-ed-link-form">
        {shown === 'ecoledirecte' ? (
          <EdLinkForm mode="link" id="login-form" onDone={reloadEd} />
        ) : (
          <PronoteLinkForm
            id="login-form"
            url={pronote?.url ?? ''}
            kind={pronote?.kind}
            identifiant={pronote?.username}
            onDone={reloadEd}
          />
        )}
      </div>
    </div>
  );
}

/* --------------------------------- 3. Google --------------------------------- */

const GOOGLE_ROWS: { feature: 'calendar' | 'gmail'; label: string; help: string }[] = [
  {
    feature: 'calendar',
    label: 'Google Agenda',
    help: 'Affiche votre agenda, calcule vos créneaux libres et y place vos tâches.',
  },
  {
    feature: 'gmail',
    label: 'Gmail',
    help: 'Liste vos mails récents (le contenu n’est jamais enregistré) pour en faire des tâches.',
  },
];

export function GoogleStep() {
  const { google, reloadGoogle } = useIntegrations();
  const action = useAction();
  // Retour d'une autorisation Google : le statut est relu pour détecter ce qui vient d'être connecté.
  useEffect(() => {
    void reloadGoogle();
  }, [reloadGoogle]);
  if (!google?.enabled) return null;
  const connect = (feature: GoogleFeature) =>
    action.run(async () => {
      const { url } = await api.post<{ url: string }>('/api/google/connect', { feature });
      window.location.assign(url);
    });
  return (
    <div className="panel-onboarding-step">
      <p>
        {google.gmailEnabled
          ? 'Connectez Google pour planifier vos tâches dans vos créneaux libres (Agenda) et transformer un mail en tâche (Gmail).'
          : 'Connectez Google pour planifier vos tâches dans vos créneaux libres (Agenda).'}
      </p>
      {google.needsReauth && (
        <Callout kind="warn">
          L’accès Google a expiré ou a été révoqué : reconnectez les fonctionnalités ci-dessous.
        </Callout>
      )}
      {GOOGLE_ROWS.filter((row) => google.gmailEnabled || row.feature === 'calendar').map((row) => {
        const on = google.features[row.feature];
        return (
          <div className="setting panel-connection" key={row.feature}>
            <div className="panel-connection-text">
              <span>
                {row.label} <Pill ok={on}>{on ? 'Connecté' : 'Non connecté'}</Pill>
              </span>
              <small>{row.help}</small>
            </div>
            <Button
              disabled={action.busy || isNativeApp()}
              aria-label={`${on ? 'Reconnecter' : 'Connecter'} ${row.label}`}
              onClick={() => void connect(row.feature)}
            >
              {on ? 'Reconnecter' : 'Connecter'}
            </Button>
          </div>
        );
      })}
      {action.error && <p className="panel-form-error">{action.error}</p>}
      <p className="panel-muted">
        {isNativeApp() ? GOOGLE_LINK_ON_SITE : 'Vous serez redirigé vers Google, puis ramené ici.'}
        {google.gmailEnabled && ' L’envoi de mails (optionnel) se règle dans les Paramètres.'}
      </p>
    </div>
  );
}

/* ------------------------------ 4. Préférences ------------------------------ */

export function PreferencesStep() {
  const { user, ed, google } = useIntegrations();
  const { updateUser } = useSession();
  const settings = useEdp().useUserSettings();
  const uid = useId();
  const home = useAction();
  const pages = availableHomePages(homePageContext(ed, google));
  const selectedHome = effectiveHomePage(user.homePage, ed, google);
  const density = toDensity(settings.get('displayDensity'));
  return (
    <div className="panel-onboarding-step">
      <div className="setting" id="onboarding-theme">
        <div className="setting-label">
          <span>Thème</span>
        </div>
        <DisplayThemeController
          id={`${uid}-theme`}
          fieldsetName="onboarding-theme"
          selected={settings.get('displayTheme')}
          onChange={(value: string) => settings.set('displayTheme', value)}
        />
      </div>
      <div className="setting" id="onboarding-density">
        <div className="setting-label">
          <span>Densité de l’interface</span>
        </div>
        <SegmentedControl
          id={`${uid}-density`}
          fieldsetName="onboarding-density"
          segments={[...DENSITIES]}
          displayedSegments={DENSITIES.map((d) => DENSITY_LABEL[d])}
          selected={density}
          onChange={(value: string) => settings.set('displayDensity', value)}
        />
      </div>
      <div className="panel-task detailed-task panel-onboarding-preview" aria-hidden="true">
        <div className="task-header">
          <h4 className="panel-task-name">Réviser le chapitre 4</h4>
          <span className="interrogation-alert">prioritaire</span>
        </div>
        <span className="add-date">Aperçu : la densité s’applique à toute l’interface</span>
      </div>
      <div className="setting" id="onboarding-home">
        <div className="setting-label">
          <span>Page d’accueil</span>
        </div>
        <DropDownMenu
          id={`${uid}-home`}
          name="onboarding-home"
          options={pages}
          displayedOptions={pages.map((p) => HOME_PAGE_LABEL[p])}
          selected={selectedHome}
          onChange={(value: HomePage) => {
            if (value === selectedHome) return;
            void home.run(async () => {
              await api.patch('/api/account/preferences', { homePage: value });
              updateUser({ homePage: value });
            });
          }}
        />
        {home.error && <p className="panel-form-error">{home.error}</p>}
      </div>
      <p className="panel-muted">
        Le thème et la densité sont propres à cet appareil. Tout se change plus tard dans les
        Paramètres.
      </p>
    </div>
  );
}

/* ------------------------------ 5. Visite guidée ------------------------------ */

export function TourStep({ available }: { available: boolean }) {
  return (
    <div className="panel-onboarding-step">
      <p>
        Une visite d’une minute vous montre, sur la vraie interface, où trouver le Cahier de texte
        et « Nouvelle tâche », comment lier une tâche à un devoir, comment la planifier dans
        l’Agenda et les raccourcis clavier.
      </p>
      <p className="panel-muted">
        {available
          ? 'Échap l’interrompt à tout moment, et elle se relance depuis les Paramètres.'
          : 'La visite guidée n’est pas disponible pour le moment.'}
      </p>
    </div>
  );
}

/* --------------------------------- 6. Fin --------------------------------- */

const RECAP_PILL: Record<StepStatus, { ok: boolean | null; text: string }> = {
  done: { ok: true, text: 'Connecté' },
  partial: { ok: null, text: 'À moitié' },
  skipped: { ok: false, text: 'Non connecté' },
  todo: { ok: false, text: 'Non connecté' },
};

export function DoneStep({
  items,
  onOpenSettings,
}: {
  items: RecapItem[];
  onOpenSettings: (section: SettingsSectionId) => void;
}) {
  return (
    <div className="panel-onboarding-step">
      <p>Voici où en est la configuration de votre compte :</p>
      <ul className="panel-onboarding-recap">
        {items.map((item) => {
          const pill = RECAP_PILL[item.status];
          const done = item.status === 'done';
          return (
            <li key={item.label}>
              <span className="panel-onboarding-recap-label">{item.label}</span>
              <Pill ok={pill.ok}>{pill.text}</Pill>
              {!done && item.settingsSection && (
                <a
                  className="panel-link"
                  href={`/app/0/settings/${item.settingsSection}`}
                  onClick={(e) => {
                    e.preventDefault();
                    onOpenSettings(item.settingsSection!);
                  }}
                >
                  Terminer dans les Paramètres
                </a>
              )}
            </li>
          );
        })}
      </ul>
      <p className="panel-muted">
        Retrouvez « Revoir la présentation » et la visite guidée dans les Paramètres, section «
        Général ».
      </p>
    </div>
  );
}
