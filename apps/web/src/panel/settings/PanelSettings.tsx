/**
 * Sections du panel dans la page Paramètres d'EDP (même structure `.setting`, mêmes composants) :
 * profil et sessions, règles de temps libre, connexions (Google / Gmail, École Directe), sécurité
 * (mot de passe, double authentification TOTP).
 */
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { AccountInfo, GoogleFeature, SettingsInput } from '@panel/shared';
import { api } from '../../api';
import { Button, CheckBox, DropDownMenu, TextInput } from '../../edp/components';
import type { SchoolSource } from '../../edp/data';
import { fmtDateTime, WEEKDAYS } from '../../format';
import { useSession } from '../../session';
import { useIntegrations } from '../AppShell';
import { useConfirm } from '../ConfirmPopUp';
import { EdLinkForm } from '../EdLinkForm';
import { PronoteLinkForm } from '../PronoteLinkForm';
import { PrivacyLink } from '../PrivacyLink';
import { PanelError, PanelLoading, useAction, useLoad } from '../ui';
import { AVATAR_ACCEPT, avatarUrl, fileToAvatarDataUrl } from './avatar';
import { PresentationSection } from './PresentationSection';

const ZONES = [
  'Europe/Paris',
  'Europe/Brussels',
  'Europe/Zurich',
  'Europe/London',
  'America/Montreal',
  'America/New_York',
  'Africa/Casablanca',
  'Indian/Reunion',
  'Pacific/Noumea',
  'UTC',
];

function Heading({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <h2 className="heading panel-settings-heading" id={id}>
      {children}
    </h2>
  );
}

function SubHeading({ children }: { children: ReactNode }) {
  return (
    <div className="split-heading">
      <hr />
      <h3 className="heading">{children}</h3>
    </div>
  );
}

function Status({ ok, children }: { ok: boolean | null; children: ReactNode }) {
  return (
    <span className={`panel-status${ok === true ? ' ok' : ok === false ? ' ko' : ''}`}>
      {children}
    </span>
  );
}

function Message({ error, ok }: { error?: string | null; ok?: string | null }) {
  if (error) return <p className="panel-form-error">{error}</p>;
  if (ok)
    return (
      <p className="panel-form-ok" role="status">
        {ok}
      </p>
    );
  return null;
}

// --- Profil et sessions -------------------------------------------------------------------------

/** Photo de profil stockée par l'API ; sans photo, les initiales du nom s'affichent. */
function ProfilePhotoForm({ account, onChange }: { account: AccountInfo; onChange: () => void }) {
  const session = useSession();
  const fileInput = useRef<HTMLInputElement>(null);
  const photo = useAction();
  const { confirm, confirmPopUp } = useConfirm();
  const [ok, setOk] = useState<string | null>(null);
  const version = account.avatarVersion;
  const initials = account.user.displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase();

  const refreshAfterChange = async () => {
    // La session porte la version de la photo : l'en-tête et la page Compte se mettent à jour avec elle.
    await session.refresh();
    onChange();
  };

  return (
    <div className="setting panel-setting-form panel-profile-photo" id="panel-profile-photo">
      {version ? (
        <img
          className="panel-profile-photo-preview"
          src={avatarUrl(version)}
          alt="Votre photo de profil"
        />
      ) : (
        <span
          className="panel-profile-photo-preview panel-profile-photo-initials"
          aria-hidden="true"
        >
          {initials}
        </span>
      )}
      <div className="panel-profile-photo-actions">
        <input
          ref={fileInput}
          type="file"
          accept={AVATAR_ACCEPT}
          hidden
          aria-label="Choisir une photo de profil"
          onChange={(e) => {
            const file = e.target.files?.[0];
            // Vide le champ : choisir à nouveau le même fichier déclenche bien un changement.
            e.target.value = '';
            if (!file) return;
            setOk(null);
            void photo.run(async () => {
              const dataUrl = await fileToAvatarDataUrl(file);
              await api.put('/api/account/avatar', { dataUrl });
              await refreshAfterChange();
              setOk('Photo de profil enregistrée.');
            });
          }}
        />
        <Button state={photo.busy ? 'submitting' : ''} onClick={() => fileInput.current?.click()}>
          {version ? 'Changer la photo' : 'Ajouter une photo'}
        </Button>
        {version && (
          <Button
            state={photo.busy ? 'submitting' : ''}
            onClick={async () => {
              if (
                !(await confirm('Supprimer votre photo de profil ?', {
                  confirmLabel: 'Supprimer',
                  danger: true,
                }))
              ) {
                return;
              }
              setOk(null);
              void photo.run(async () => {
                await api.del('/api/account/avatar');
                await refreshAfterChange();
                setOk('Photo de profil supprimée.');
              });
            }}
          >
            Supprimer
          </Button>
        )}
        <Message error={photo.error} ok={ok} />
      </div>
      {confirmPopUp}
    </div>
  );
}

function ProfileSection({ account, onChange }: { account: AccountInfo; onChange: () => void }) {
  const [name, setName] = useState(account.user.displayName);
  const [ok, setOk] = useState<string | null>(null);
  const profile = useAction();
  const sessions = useAction();
  return (
    <>
      <SubHeading>Profil et sessions</SubHeading>
      <ProfilePhotoForm account={account} onChange={onChange} />
      <form
        className="setting panel-setting-form"
        id="panel-display-name"
        onSubmit={(e) => {
          e.preventDefault();
          void profile.run(async () => {
            await api.patch('/api/account/profile', { displayName: name });
            setOk('Nom enregistré.');
            onChange();
          });
        }}
      >
        <label className="panel-setting-label" htmlFor="panel-display-name-input">
          Nom affiché
        </label>
        <TextInput
          id="panel-display-name-input"
          textType="text"
          autoComplete="name"
          enterKeyHint="done"
          value={name}
          maxLength={60}
          isRequired={true}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value)}
        />
        <Button buttonType="submit" state={profile.busy ? 'submitting' : ''}>
          Enregistrer
        </Button>
      </form>
      <Message error={profile.error} ok={ok} />
      <div className="setting" id="panel-revoke-sessions">
        <span>Déconnecter mes autres appareils</span>
        <Button
          state={sessions.busy ? 'submitting' : ''}
          onClick={() =>
            void sessions.run(async () => {
              await api.post('/api/account/sessions/revoke-others');
              setOk('Les autres sessions ont été fermées.');
            })
          }
        >
          Déconnecter
        </Button>
      </div>
      <Message error={sessions.error} />
    </>
  );
}

// --- Temps libre -------------------------------------------------------------------------------

function TimeRulesSection() {
  const loaded = useLoad(() => api.get<SettingsInput>('/api/settings'));
  const [s, setS] = useState<SettingsInput | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const action = useAction();
  useEffect(() => {
    if (loaded.data) setS(loaded.data);
  }, [loaded.data]);

  if (loaded.loading && !s) return <PanelLoading />;
  if (loaded.error) return <PanelError error={loaded.error} onRetry={() => void loaded.reload()} />;
  if (!s) return null;
  const update = (patch: Partial<SettingsInput>) => {
    setOk(null);
    setS({ ...s, ...patch });
  };

  return (
    <form
      className="panel-time-rules"
      onSubmit={(e) => {
        e.preventDefault();
        void action.run(async () => {
          await api.put('/api/settings', s);
          setOk('Règles enregistrées : les créneaux libres sont recalculés.');
        });
      }}
    >
      <p className="panel-muted">
        Ces règles servent à calculer vos créneaux libres (agenda, planification des tâches).
      </p>
      <div className="setting">
        <span>Fuseau horaire</span>
        <DropDownMenu
          name="panel-timezone"
          options={ZONES.includes(s.timezone) ? ZONES : [s.timezone, ...ZONES]}
          selected={s.timezone}
          onChange={(v: string) => update({ timezone: v })}
        />
      </div>
      <div className="setting">
        <label htmlFor="panel-day-start">Début de journée</label>
        <input
          id="panel-day-start"
          className="panel-input panel-time-input"
          type="time"
          value={s.dayStart}
          onChange={(e) => update({ dayStart: e.target.value })}
          required
        />
      </div>
      <div className="setting">
        <label htmlFor="panel-day-end">Fin de journée</label>
        <input
          id="panel-day-end"
          className="panel-input panel-time-input"
          type="time"
          value={s.dayEnd}
          onChange={(e) => update({ dayEnd: e.target.value })}
          required
        />
      </div>
      <div className="setting">
        <label htmlFor="panel-min-slot">Créneau minimum (minutes)</label>
        <input
          id="panel-min-slot"
          className="panel-input panel-time-input"
          type="number"
          inputMode="numeric"
          enterKeyHint="done"
          min={10}
          max={240}
          step={5}
          value={s.minSlotMinutes}
          onChange={(e) => update({ minSlotMinutes: Number(e.target.value) })}
          required
        />
      </div>
      <div className="setting panel-setting-column" id="panel-lunch">
        <CheckBox
          id="panel-lunch-enabled"
          label="Retirer l’heure du déjeuner des créneaux libres"
          checked={s.lunchEnabled}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
            update({ lunchEnabled: e.target.checked })
          }
        />
        {s.lunchEnabled && (
          <ul className="panel-breaks">
            <li>
              <input
                className="panel-input panel-time-input"
                type="time"
                aria-label="Début du déjeuner"
                value={s.lunchStart}
                onChange={(e) => update({ lunchStart: e.target.value })}
                required
              />
              <span>à</span>
              <input
                className="panel-input panel-time-input"
                type="time"
                aria-label="Fin du déjeuner"
                value={s.lunchEnd}
                onChange={(e) => update({ lunchEnd: e.target.value })}
                required
              />
            </li>
          </ul>
        )}
      </div>
      <div className="setting panel-setting-column">
        <span>Autres pauses</span>
        <ul className="panel-breaks">
          {s.breaks.map((b, i) => (
            <li key={i}>
              <input
                className="panel-input panel-time-input"
                type="time"
                aria-label="Début de pause"
                value={b.start}
                onChange={(e) =>
                  update({
                    breaks: s.breaks.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)),
                  })
                }
              />
              <span>à</span>
              <input
                className="panel-input panel-time-input"
                type="time"
                aria-label="Fin de pause"
                value={b.end}
                onChange={(e) =>
                  update({
                    breaks: s.breaks.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)),
                  })
                }
              />
              <Button onClick={() => update({ breaks: s.breaks.filter((_, j) => j !== i) })}>
                Retirer
              </Button>
            </li>
          ))}
        </ul>
        {s.breaks.length < 6 && (
          <Button
            onClick={() => update({ breaks: [...s.breaks, { start: '12:00', end: '13:00' }] })}
          >
            Ajouter une pause
          </Button>
        )}
      </div>
      <div className="setting panel-setting-column">
        <span>Jours sans créneau libre</span>
        <div className="panel-weekdays">
          {[1, 2, 3, 4, 5, 6, 0].map((d) => (
            <CheckBox
              key={d}
              id={`panel-excluded-day-${d}`}
              label={WEEKDAYS[d]}
              checked={s.excludedDays.includes(d)}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                update({
                  excludedDays: e.target.checked
                    ? [...s.excludedDays, d]
                    : s.excludedDays.filter((x) => x !== d),
                })
              }
            />
          ))}
        </div>
      </div>
      <Message error={action.error} ok={ok} />
      <Button buttonType="submit" state={action.busy ? 'submitting' : ''}>
        Enregistrer les règles
      </Button>
    </form>
  );
}

// --- Connexions --------------------------------------------------------------------------------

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
    help: 'Archiver, changer de libellé et marquer comme lu ou non lu dans Gmail. Optionnel.',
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
            <Button disabled={blocked || action.busy} onClick={() => void connect(f.feature)}>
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

// --- Sécurité ----------------------------------------------------------------------------------

function PasswordForm({ account, onDone }: { account: AccountInfo; onDone: () => void }) {
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', username: '' });
  const [ok, setOk] = useState<string | null>(null);
  const action = useAction();
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [k]: e.target.value });
  return (
    <form
      className="panel-form panel-settings-form"
      onSubmit={(e) => {
        e.preventDefault();
        void action.run(async () => {
          await api.post('/api/account/password', {
            ...(account.hasPassword
              ? { currentPassword: form.currentPassword }
              : { username: form.username }),
            newPassword: form.newPassword,
          });
          setForm({ currentPassword: '', newPassword: '', username: '' });
          setOk(account.hasPassword ? 'Mot de passe modifié.' : 'Mot de passe créé.');
          onDone();
        });
      }}
    >
      {account.hasPassword ? (
        <label className="panel-field">
          <span>Mot de passe actuel</span>
          <TextInput
            textType="password"
            autoComplete="current-password"
            enterKeyHint="next"
            value={form.currentPassword}
            onChange={set('currentPassword')}
            isRequired={true}
          />
        </label>
      ) : (
        <label className="panel-field">
          <span>Nom d’utilisateur</span>
          <TextInput
            textType="text"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="next"
            value={form.username}
            onChange={set('username')}
            isRequired={true}
          />
        </label>
      )}
      <label className="panel-field">
        <span>
          {account.hasPassword ? 'Nouveau mot de passe' : 'Mot de passe'} (8 caractères minimum)
        </span>
        <TextInput
          textType="password"
          autoComplete="new-password"
          enterKeyHint="go"
          value={form.newPassword}
          onChange={set('newPassword')}
          isRequired={true}
        />
      </label>
      <Message error={action.error} ok={ok} />
      <div>
        <Button buttonType="submit" state={action.busy ? 'submitting' : ''}>
          {account.hasPassword ? 'Changer le mot de passe' : 'Créer un mot de passe'}
        </Button>
      </div>
    </form>
  );
}

function TotpPanel({ account, onDone }: { account: AccountInfo; onDone: () => void }) {
  const [setup, setSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const action = useAction();

  if (!account.hasPassword) {
    return (
      <p className="panel-muted">
        Créez d’abord un mot de passe pour activer la double authentification.
      </p>
    );
  }
  if (account.totpEnabled) {
    return (
      <form
        className="panel-form panel-settings-form"
        onSubmit={(e) => {
          e.preventDefault();
          void action.run(async () => {
            await api.post('/api/account/totp/disable', { password, code });
            setPassword('');
            setCode('');
            onDone();
          });
        }}
      >
        <p className="panel-form-ok">La double authentification (TOTP) est active.</p>
        <label className="panel-field">
          <span>Mot de passe</span>
          <TextInput
            textType="password"
            autoComplete="current-password"
            enterKeyHint="next"
            value={password}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPassword(e.target.value)}
            isRequired={true}
          />
        </label>
        <label className="panel-field">
          <span>Code actuel</span>
          <TextInput
            textType="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]*"
            enterKeyHint="go"
            maxLength={6}
            value={code}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCode(e.target.value)}
            isRequired={true}
          />
        </label>
        <Message error={action.error} />
        <div>
          <Button
            buttonType="submit"
            className="panel-danger-button"
            state={action.busy ? 'submitting' : ''}
          >
            Désactiver
          </Button>
        </div>
      </form>
    );
  }
  if (!setup) {
    return (
      <>
        <p className="panel-muted">
          Fortement recommandé : protégez votre connexion par mot de passe avec un code temporaire.
        </p>
        <Message error={action.error} />
        <Button
          state={action.busy ? 'submitting' : ''}
          onClick={() =>
            void action.run(async () =>
              setSetup(
                await api.post<{ secret: string; otpauthUri: string }>('/api/account/totp/setup'),
              ),
            )
          }
        >
          Activer la double authentification
        </Button>
      </>
    );
  }
  return (
    <form
      className="panel-form panel-settings-form"
      onSubmit={(e) => {
        e.preventDefault();
        void action.run(async () => {
          await api.post('/api/account/totp/enable', { code });
          setSetup(null);
          setCode('');
          onDone();
        });
      }}
    >
      <p className="panel-muted">
        Ajoutez ce secret dans votre application d’authentification (Aegis, 1Password, Google
        Authenticator…), puis saisissez le code à 6 chiffres.
      </p>
      <code className="panel-secret">{setup.secret}</code>
      <a className="panel-link" href={setup.otpauthUri}>
        Ouvrir dans l’application d’authentification
      </a>
      <label className="panel-field">
        <span>Code à 6 chiffres</span>
        <TextInput
          textType="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          enterKeyHint="go"
          maxLength={6}
          value={code}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCode(e.target.value)}
          isRequired={true}
        />
      </label>
      <Message error={action.error} />
      <div className="panel-pop-up-buttons">
        <Button onClick={() => setSetup(null)}>Annuler</Button>
        <Button buttonType="submit" state={action.busy ? 'submitting' : ''}>
          Valider
        </Button>
      </div>
    </form>
  );
}

// --- Assemblage --------------------------------------------------------------------------------

export function PanelSettingsSections() {
  const { config } = useIntegrations();
  const account = useLoad(() => api.get<AccountInfo>('/api/account'));
  return (
    <div className="panel-settings">
      <Heading id="presentation">Présentation et préférences</Heading>
      <PresentationSection />

      <Heading id="connexions">Connexions</Heading>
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

      <Heading id="temps-libre">Temps libre</Heading>
      <TimeRulesSection />

      <Heading id="securite">Compte et sécurité</Heading>
      {account.loading && !account.data ? (
        <PanelLoading />
      ) : account.error || !account.data ? (
        <PanelError error={account.error} onRetry={() => void account.reload()} />
      ) : (
        <>
          <ProfileSection account={account.data} onChange={() => void account.reload()} />
          <SubHeading>Mot de passe</SubHeading>
          <PasswordForm account={account.data} onDone={() => void account.reload()} />
          <SubHeading>Double authentification (TOTP)</SubHeading>
          <TotpPanel account={account.data} onDone={() => void account.reload()} />
          <SubHeading>Données personnelles</SubHeading>
          <p className="panel-muted">
            Les données traitées par Panel, leur durée de conservation et vos droits sont détaillés
            dans la <PrivacyLink>politique de confidentialité</PrivacyLink>.
          </p>
        </>
      )}
    </div>
  );
}
