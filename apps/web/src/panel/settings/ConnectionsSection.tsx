/** Paramètres › Connexions : Google (Calendar, Gmail), École Directe, Pronote et assistant IA. */
import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { GoogleFeature } from '@panel/shared';
import { api } from '../../api';
import { Button, DropDownMenu } from '../../edp/components';
import type { SchoolSource } from '../../edp/data';
import { fmtDateTime } from '../../format';
import { useIntegrations } from '../AppShell';
import { useConfirm } from '../ConfirmPopUp';
import { EdLinkForm } from '../EdLinkForm';
import { PrivacyLink } from '../PrivacyLink';
import { PronoteLinkForm } from '../PronoteLinkForm';
import { useAction } from '../ui';
import { AiSection } from './AiSection';
import { Message } from './SecurityForms';
import { Status, SubHeading } from './SettingsParts';
import { GOOGLE_LINK_ON_SITE } from '../native/google';
import { isNativeApp } from '../native/plugins';

const GOOGLE_FEATURES: {
  feature: GoogleFeature;
  label: string;
  help: string;
  requires?: GoogleFeature;
}[] = [
  {
    feature: 'calendar',
    label: 'Google Calendar',
    help: 'Afficher votre agenda, calculer vos créneaux libres et créer des événements pour vos tâches.',
  },
  {
    feature: 'gmail',
    label: 'Gmail (lecture)',
    help: 'Lister vos mails récents et non lus. Le contenu n’est jamais enregistré.',
  },
  {
    feature: 'gmail_send',
    label: 'Gmail (envoi)',
    help: 'Envoyer et répondre à des mails depuis Panel. Optionnel.',
    requires: 'gmail',
  },
  {
    feature: 'gmail_modify',
    label: 'Gmail (modification)',
    help: 'Archiver, changer de libellé, supprimer et marquer comme lu ou non lu dans Gmail. Optionnel.',
    requires: 'gmail',
  },
];

function GoogleConnections() {
  const { google, reloadGoogle } = useIntegrations();
  const action = useAction();
  const { confirm, confirmPopUp } = useConfirm();
  if (!google) return <p className="panel-muted">Statut Google indisponible.</p>;
  if (!google.enabled) {
    return (
      <p className="panel-muted">
        L’intégration Google n’est pas configurée sur cette instance (GOOGLE_CLIENT_ID /
        GOOGLE_CLIENT_SECRET omis) : Calendar et Gmail sont désactivés, le reste fonctionne
        normalement.
      </p>
    );
  }
  const connect = (feature: GoogleFeature | null) =>
    action.run(async () => {
      const { url } = await api.post<{ url: string }>('/api/google/connect', { feature });
      window.location.assign(url);
    });
  return (
    <>
      <p className="panel-muted">
        {google.linked ? (
          <>
            Compte Google : <strong>{google.email ?? 'rattaché'}</strong>
          </>
        ) : (
          'Aucun compte Google rattaché. Activer une fonctionnalité le rattache automatiquement.'
        )}
      </p>
      {isNativeApp() && <p className="panel-muted">{GOOGLE_LINK_ON_SITE}</p>}
      {google.needsReauth && (
        <p className="panel-form-error">
          La connexion a expiré ou a été révoquée côté Google : reconnectez les fonctionnalités.
        </p>
      )}
      {!google.gmailEnabled && (
        <p className="panel-muted">Gmail est désactivé sur cette instance (DISABLE_GMAIL).</p>
      )}
      {GOOGLE_FEATURES.filter((f) => google.gmailEnabled || f.feature === 'calendar').map((f) => {
        const on = google.features[f.feature];
        const blocked = f.requires ? !google.features[f.requires] : false;
        return (
          <div className="setting panel-connection" key={f.feature}>
            <div className="panel-connection-text">
              <span>
                {f.label} <Status ok={on}>{on ? 'Activé' : 'Désactivé'}</Status>
              </span>
              <small>{f.help}</small>
            </div>
            <Button
              disabled={blocked || action.busy || isNativeApp()}
              onClick={() => void connect(f.feature)}
            >
              {on ? 'Reconnecter' : 'Connecter'}
            </Button>
          </div>
        );
      })}
      <Message error={action.error} />
      {google.linked && (
        <div className="setting">
          <span>Révoquer l’accès à Calendar et Gmail</span>
          <Button
            className="panel-danger-button"
            onClick={async () => {
              if (
                !(await confirm('Révoquer l’accès à Calendar et Gmail ?', {
                  confirmLabel: 'Révoquer',
                  danger: true,
                }))
              ) {
                return;
              }
              void action.run(async () => {
                await api.post('/api/google/revoke');
                await reloadGoogle();
              });
            }}
          >
            Révoquer
          </Button>
        </div>
      )}
      {confirmPopUp}
    </>
  );
}

/**
 * Choix de l'élève affiché. Pour la source affichée, l'élève est celui de l'URL (`/app/:userId`, index de
 * l'élève) : on change l'URL et AppShell l'enregistre ; sinon il est enregistré directement.
 */
function useSelectStudent(source: SchoolSource) {
  const { school, reloadEd } = useIntegrations();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  return async (students: { id: number }[], studentId: number) => {
    const index = students.findIndex((s) => s.id === studentId);
    if (school === source && index >= 0) {
      navigate(pathname.replace(/^\/app\/[^/]+/, `/app/${index}`), { replace: true });
      return;
    }
    await api.put(`/api/${source}/student`, { studentId });
    await reloadEd();
  };
}

function EdConnection() {
  const { edAccount: ed, config, reloadEd } = useIntegrations();
  const selectStudent = useSelectStudent('ecoledirecte');
  const [reconnect, setReconnect] = useState(false);
  const [ok, setOk] = useState<string | null>(null);
  const action = useAction();

  if (!ed) return <p className="panel-muted">Statut École Directe indisponible.</p>;
  if (!config.edServerEnabled && !ed.linked) {
    return (
      <p className="panel-muted">
        École Directe n’est pas configuré sur cette instance : il faut le relais hébergé sur un VPS
        (ED_API_BASE et ED_RELAY_KEY du Worker, voir le README). Le reste fonctionne normalement.
      </p>
    );
  }
  if (!ed.linked) {
    return (
      <>
        <p className="panel-muted">
          Rattachez votre compte École Directe pour afficher notes, cahier de texte, emploi du temps
          et messagerie, et pour pouvoir vous connecter avec.
        </p>
        <div className="panel-ed-link-form">
          <EdLinkForm mode="link" id="login-form" onDone={reloadEd} />
        </div>
      </>
    );
  }
  return (
    <>
      <div className="setting">
        <span>Compte</span>
        <strong>{ed.displayName}</strong>
      </div>
      {ed.needsReauth && (
        <p className="panel-form-error">Session École Directe expirée : reconnectez-vous.</p>
      )}
      {ed.passwordSaved && (
        <div className="setting">
          <span>Mot de passe enregistré (reconnexion automatique)</span>
          <Button
            className="panel-danger-button"
            state={action.busy ? 'submitting' : ''}
            disabled={action.busy}
            onClick={() =>
              void action.run(async () => {
                await api.del('/api/ecoledirecte/password');
                setOk('Mot de passe oublié.');
                await reloadEd();
              })
            }
          >
            Oublier
          </Button>
        </div>
      )}
      {ed.students.length > 1 && (
        <div className="setting">
          <span>Élève affiché</span>
          <DropDownMenu
            name="panel-student"
            options={ed.students.map((s) => s.id)}
            displayedOptions={ed.students.map((s) =>
              s.className ? `${s.name} (${s.className})` : s.name,
            )}
            selected={ed.selectedStudentId ?? ed.students[0]?.id}
            onChange={(v: string | number) =>
              void action.run(() => selectStudent(ed.students, Number(v)))
            }
          />
        </div>
      )}
      <div className="setting">
        <span>
          Dernière synchronisation : {ed.lastSyncAt ? fmtDateTime(ed.lastSyncAt) : 'jamais'}{' '}
          {ed.lastStatus && (
            <Status ok={ed.lastStatus === 'ok'}>
              {ed.lastStatus === 'ok' ? 'OK' : `erreur : ${ed.lastError ?? ''}`}
            </Status>
          )}
        </span>
        <Button
          state={action.busy ? 'submitting' : ''}
          disabled={action.busy}
          onClick={() =>
            void action.run(async () => {
              const r = await api.post<{ homework: number; grades: number }>(
                '/api/ecoledirecte/sync',
              );
              setOk(
                `${r.grades} note(s) synchronisée(s). Les ${r.homework} devoir(s) sont lus en direct dans le cahier de texte.`,
              );
              await reloadEd();
            })
          }
        >
          Synchroniser
        </Button>
      </div>
      <Message error={action.error} ok={ok} />
      {config.edServerEnabled && (
        <div className="setting">
          <span>Se reconnecter à École Directe</span>
          <Button onClick={() => setReconnect(!reconnect)}>
            {reconnect ? 'Annuler' : 'Se reconnecter'}
          </Button>
        </div>
      )}
      {reconnect && (
        <div className="panel-ed-link-form">
          <EdLinkForm
            mode="link"
            id="login-form"
            passwordSaved={ed.passwordSaved}
            onDone={async () => {
              setReconnect(false);
              await reloadEd();
            }}
          />
        </div>
      )}
    </>
  );
}

function PronoteConnection() {
  const { pronote, edAccount, school, reloadEd } = useIntegrations();
  const selectStudent = useSelectStudent('pronote');
  const [reconnect, setReconnect] = useState(false);
  const action = useAction();
  const { confirm, confirmPopUp } = useConfirm();

  if (!pronote) return <p className="panel-muted">Statut Pronote indisponible.</p>;
  if (!pronote.linked) {
    return (
      <>
        <p className="panel-muted">
          Facultatif. Rattachez votre compte Pronote pour afficher son cahier de textes, ses notes,
          son emploi du temps, sa vie scolaire et ses discussions dans Panel.
          {edAccount?.linked && ' École Directe étant rattaché, c’est lui qui reste affiché.'}
        </p>
        <div className="panel-ed-link-form">
          <PronoteLinkForm id="login-form" onDone={reloadEd} />
        </div>
      </>
    );
  }
  return (
    <>
      <div className="setting">
        <span>Compte</span>
        <strong>{pronote.displayName}</strong>
      </div>
      <div className="setting">
        <span>Espace</span>
        <span className="panel-muted panel-pronote-url">{pronote.url}</span>
      </div>
      {school !== 'pronote' && (
        <p className="panel-muted">
          École Directe est rattaché : c’est lui qui est affiché. Détachez-le pour utiliser Pronote.
        </p>
      )}
      {pronote.needsReauth && (
        <p className="panel-form-error">Session Pronote expirée : reconnectez-vous.</p>
      )}
      {pronote.students.length > 1 && (
        <div className="setting">
          <span>Élève affiché</span>
          <DropDownMenu
            name="panel-pronote-student"
            options={pronote.students.map((s) => s.id)}
            displayedOptions={pronote.students.map((s) =>
              s.className ? `${s.name} (${s.className})` : s.name,
            )}
            selected={pronote.selectedStudentId ?? pronote.students[0]?.id}
            onChange={(v: string | number) =>
              void action.run(() => selectStudent(pronote.students, Number(v)))
            }
          />
        </div>
      )}
      <div className="setting">
        <span>
          Dernière connexion : {pronote.lastSyncAt ? fmtDateTime(pronote.lastSyncAt) : 'jamais'}
        </span>
        <Button onClick={() => setReconnect(!reconnect)}>
          {reconnect ? 'Annuler' : 'Se reconnecter'}
        </Button>
      </div>
      {reconnect && (
        <div className="panel-ed-link-form">
          <PronoteLinkForm
            id="login-form"
            url={pronote.url ?? ''}
            kind={pronote.kind}
            identifiant={pronote.username}
            onDone={async () => {
              setReconnect(false);
              await reloadEd();
            }}
          />
        </div>
      )}
      <div className="setting">
        <span>Détacher Pronote</span>
        <Button
          className="panel-danger-button"
          disabled={action.busy}
          onClick={async () => {
            if (
              !(await confirm('Détacher Pronote de votre compte ?', {
                confirmLabel: 'Détacher',
                danger: true,
              }))
            ) {
              return;
            }
            void action.run(async () => {
              await api.del('/api/pronote');
              await reloadEd();
            });
          }}
        >
          Détacher
        </Button>
      </div>
      <Message error={action.error} />
      {confirmPopUp}
    </>
  );
}

export function ConnectionsSection() {
  const { config, google } = useIntegrations();
  return (
    <>
      <p className="panel-muted">
        Vos identifiants et jetons sont chiffrés avant d’être enregistrés. Voir la{' '}
        <PrivacyLink>politique de confidentialité</PrivacyLink>.
      </p>
      <SubHeading>Google (Calendar et Gmail)</SubHeading>
      <GoogleConnections />
      <SubHeading>École Directe</SubHeading>
      <EdConnection />
      {config.pronoteEnabled && (
        <>
          <SubHeading>Pronote</SubHeading>
          <PronoteConnection />
        </>
      )}
      {google?.enabled && google.gmailEnabled && (
        <>
          <SubHeading>Assistant IA</SubHeading>
          <AiSection />
        </>
      )}
    </>
  );
}
