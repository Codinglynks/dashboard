/** Paramètres › Compte et sécurité : profil, méthodes de connexion, mot de passe, double authentification, appareils. */
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { AccountInfo } from '@panel/shared';
import { api } from '../../api';
import { Button, TextInput } from '../../edp/components';
import { fmtDateTime, PROVIDER_LABEL } from '../../format';
import { useSession } from '../../session';
import { useIntegrations } from '../AppShell';
import { useConfirm } from '../ConfirmPopUp';
import { PrivacyLink } from '../PrivacyLink';
import { PanelError, PanelLoading, useAction, useLoad } from '../ui';
import { AVATAR_ACCEPT, avatarUrl, fileToAvatarDataUrl } from './avatar';
import { Message, PasswordForm, TotpPanel } from './SecurityForms';
import { SubHeading } from './SettingsParts';
import { TrustedDevices } from './TrustedDevices';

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
  return (
    <>
      <SubHeading>Profil</SubHeading>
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
    </>
  );
}

function LoginMethods({ account, onChange }: { account: AccountInfo; onChange: () => void }) {
  const { config } = useIntegrations();
  const action = useAction();
  const { confirm, confirmPopUp } = useConfirm();
  return (
    <div className="panel-login-methods" id="login-methods">
      <p className="panel-muted">
        Toutes ces méthodes ouvrent le même compte Panel. Seules les méthodes rattachées permettent
        de se connecter.
      </p>
      <ul className="panel-identities">
        {account.identities.map((i) => (
          <li key={i.id} className="panel-identity">
            <div>
              <strong>{PROVIDER_LABEL[i.provider]}</strong>
              <span className="panel-muted">
                {i.label ? `${i.label} · ` : ''}ajoutée le {fmtDateTime(i.createdAt)}
              </span>
            </div>
            <Button
              className="panel-danger-button"
              disabled={account.identities.length <= 1 || action.busy}
              onClick={async () => {
                if (
                  !(await confirm(`Détacher « ${PROVIDER_LABEL[i.provider]} » de votre compte ?`, {
                    confirmLabel: 'Détacher',
                    danger: true,
                  }))
                ) {
                  return;
                }
                void action.run(async () => {
                  await api.del(`/api/account/identities/${i.id}`);
                  onChange();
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
        {config.googleEnabled && !account.identities.some((i) => i.provider === 'google') && (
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
        {!account.identities.some((i) => i.provider === 'ecoledirecte') &&
          config.edServerEnabled && (
            <Link className="button" to="../settings/connexions">
              Rattacher École Directe
            </Link>
          )}
      </div>
      {confirmPopUp}
    </div>
  );
}

function OtherDevices() {
  const [ok, setOk] = useState<string | null>(null);
  const sessions = useAction();
  return (
    <>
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
      <Message error={sessions.error} ok={ok} />
    </>
  );
}

export function AccountSection() {
  const loaded = useLoad(() => api.get<AccountInfo>('/api/account'));
  const account = loaded.data;
  const reload = () => void loaded.reload();
  if (loaded.loading && !account) return <PanelLoading />;
  if (loaded.error || !account) return <PanelError error={loaded.error} onRetry={reload} />;
  return (
    <>
      <ProfileSection account={account} onChange={reload} />
      <SubHeading>Méthodes de connexion</SubHeading>
      <LoginMethods account={account} onChange={reload} />
      <SubHeading>Mot de passe</SubHeading>
      <PasswordForm account={account} onDone={reload} />
      <SubHeading>Double authentification (TOTP)</SubHeading>
      <TotpPanel account={account} onDone={reload} />
      {account.user.role === 'admin' && account.totpEnabled && (
        <>
          <SubHeading>Appareils de confiance</SubHeading>
          <TrustedDevices />
        </>
      )}
      <SubHeading>Appareils connectés</SubHeading>
      <OtherDevices />
      <SubHeading>Données personnelles</SubHeading>
      <p className="panel-muted">
        Les données traitées par Panel, leur durée de conservation et vos droits sont détaillés dans
        la <PrivacyLink>politique de confidentialité</PrivacyLink>.
      </p>
    </>
  );
}
