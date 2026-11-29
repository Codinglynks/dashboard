/**
 * Contenu de chaque étape de l'assistant. Chaque étape réutilise un composant existant du panel
 * (EdLinkForm, TotpPanel, DisplayThemeController…) et lit l'état réel (ED lié, Google connecté, TOTP actif).
 */
import { useEffect, useId } from 'react';
import type { ReactNode } from 'react';
import { availableHomePages } from '@panel/shared';
import type { AccountInfo, GoogleFeature, HomePage, StepStatus } from '@panel/shared';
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
import { useIntegrations } from '../AppShell';
import { HOME_PAGE_LABEL, effectiveHomePage, homePageContext } from '../homePage';
import { TotpPanel } from '../settings/PanelSettings';
import { useAction } from '../ui';
import type { RecapItem } from './recap';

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
  const { user } = useIntegrations();
  return (
    <div className="panel-onboarding-step">
      <p>
        Bienvenue, <strong>{user.displayName}</strong>. Panel réunit en un seul endroit votre
        travail à faire et votre emploi du temps :
      </p>
      <ul className="panel-onboarding-points">
        <li>le Cahier de texte d’École Directe et vos propres tâches, côte à côte ;</li>
        <li>la planification de ces tâches dans les créneaux libres de votre agenda ;</li>
        <li>vos mails Gmail, qu’un clic transforme en tâche.</li>
      </ul>
      <p className="panel-muted">
        Quelques étapes pour tout configurer. Chacune peut être passée, et la présentation se
        relance à tout moment depuis les Paramètres.
      </p>
    </div>
  );
}

/* ----------------------------- 2. École Directe ----------------------------- */

export function EdStep() {
  const { ed, config, reloadEd } = useIntegrations();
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
  if (!config.edServerEnabled) {
    return (
      <div className="panel-onboarding-step">
        <Callout kind="info">
          La liaison avec École Directe n’est pas disponible sur cette instance. Le reste de Panel
          fonctionne normalement.
        </Callout>
      </div>
    );
  }
  return (
    <div className="panel-onboarding-step">
      <p>
        Liez votre compte École Directe pour retrouver vos devoirs, vos notes et vos messages dans
        Panel. Si École Directe demande une double authentification, la question s’affichera ici.
      </p>
      {ed?.linked && ed.needsReauth && (
        <Callout kind="warn">La connexion à École Directe a expiré : reconnectez-vous.</Callout>
      )}
      <div className="panel-ed-link-form">
        <EdLinkForm mode="link" id="onboarding-ed-form" onDone={reloadEd} />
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
        Connectez Google pour planifier vos tâches dans vos créneaux libres (Agenda) et transformer
        un mail en tâche (Gmail).
      </p>
      {google.needsReauth && (
        <Callout kind="warn">
          L’accès Google a expiré ou a été révoqué : reconnectez les fonctionnalités ci-dessous.
        </Callout>
      )}
      {GOOGLE_ROWS.map((row) => {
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
              disabled={action.busy}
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
        Vous serez redirigé vers Google, puis ramené ici. L’envoi de mails (optionnel) se règle dans
        les Paramètres.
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

/* -------------------------------- 5. Sécurité -------------------------------- */

export function SecurityStep({
  account,
  onChange,
}: {
  account: AccountInfo | undefined;
  onChange: () => void;
}) {
  if (!account?.hasPassword) return null;
  if (account.totpEnabled) {
    return (
      <div className="panel-onboarding-step">
        <Callout kind="ok">
          La double authentification (TOTP) est déjà active sur ce compte.
        </Callout>
      </div>
    );
  }
  return (
    <div className="panel-onboarding-step">
      <p>
        Protégez votre connexion : un code temporaire, généré par une application
        d’authentification, s’ajoute à votre mot de passe. C’est facultatif, mais recommandé.
      </p>
      <TotpPanel account={account} onDone={onChange} />
    </div>
  );
}

/* ------------------------------ 6. Visite guidée ------------------------------ */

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

/* --------------------------------- 7. Fin --------------------------------- */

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
  onOpenSettings: (hash: string) => void;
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
              <Pill ok={pill.ok}>
                {item.step === 'security' ? (done ? 'Activée' : 'Non activée') : pill.text}
              </Pill>
              {!done && item.settingsHash && (
                <a
                  className="panel-link"
                  href={`/settings#${item.settingsHash}`}
                  onClick={(e) => {
                    e.preventDefault();
                    onOpenSettings(item.settingsHash!);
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
        Présentation et préférences ».
      </p>
    </div>
  );
}
