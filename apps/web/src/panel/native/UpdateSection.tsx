/** Paramètres › Mise à jour (application Android seulement), avec les réglages, boutons et badges d'EDP. */
import { useEffect, useState } from 'react';
import { Button, CheckBox, InfoButton } from '../../edp/components';
import { ReleaseNotes } from '../releases/PatchNotes';
import { Message } from '../settings/SecurityForms';
import { Status, SubHeading } from '../settings/SettingsParts';
import { PanelLoading, useAction } from '../ui';
import { PanelUpdate } from './plugins';
import { failureText, isBusy, lastCheckText, progressText, sizeText } from './update';
import type { UpdateState } from './update';
import './native.css';

function useUpdateState(): UpdateState | null {
  const [state, setState] = useState<UpdateState | null>(null);
  useEffect(() => {
    const listener = PanelUpdate.addListener('state', setState);
    void PanelUpdate.getState().then(setState);
    return () => void listener.then((handle) => handle.remove());
  }, []);
  return state;
}

function Candidate({ state, act }: { state: UpdateState; act: (action: () => void) => void }) {
  const { status, candidate, downloaded, canInstall } = state;
  if (!candidate) return null;
  const downloading = status === 'downloading';
  const installing = status === 'installing';
  return (
    <>
      <SubHeading>
        {candidate.channel === 'nightly' ? 'Nouvelle nightly' : 'Nouvelle version'}
      </SubHeading>
      <div className="setting panel-connection" id="update-candidate">
        <div className="panel-connection-text">
          <span>Panel {candidate.versionName}</span>
          <small>
            {downloading
              ? `Téléchargement : ${progressText(downloaded, candidate.size)}`
              : status === 'confirming'
                ? 'Confirmez l’installation dans la fenêtre d’Android.'
                : sizeText(candidate.size)}
          </small>
        </div>
        {status === 'available' && (
          <Button onClick={() => act(() => PanelUpdate.check())}>Télécharger</Button>
        )}
        {(status === 'ready' || status === 'confirming' || installing) && (
          <Button
            buttonType="submit"
            state={installing ? 'submitting' : ''}
            disabled={!canInstall}
            onClick={() => !installing && act(() => PanelUpdate.install())}
          >
            {installing ? 'Installation' : 'Installer'}
          </Button>
        )}
      </div>
      {downloading && (
        <progress
          className="panel-update-progress"
          aria-label="Téléchargement de la mise à jour"
          value={downloaded}
          max={candidate.size}
        />
      )}
      {status === 'ready' && canInstall && (
        <p className="panel-muted">
          Panel se ferme pendant l’installation. Rouvrez-le ensuite depuis l’écran d’accueil ou la
          notification.
        </p>
      )}
      <div className="panel-update-notes">
        <h3>Notes de version</h3>
        <ReleaseNotes notes={candidate.notes} />
      </div>
    </>
  );
}

export function UpdateSection() {
  const state = useUpdateState();
  const action = useAction();
  if (!state) return <PanelLoading />;
  const { status, nightly, waitsForRelease, canInstall, notifications, lastCheck, failure } = state;
  const act = (run: () => unknown) => void action.run(async () => void (await run()));
  const checking = status === 'checking';

  return (
    <>
      <div className="setting panel-connection" id="update-installed">
        <div className="panel-connection-text">
          <span>Version installée : {state.installed}</span>
          <small>
            {status === 'idle' && lastCheck > 0 && !failure && 'Panel est à jour. '}
            {lastCheckText(lastCheck)}
          </small>
        </div>
        <Button
          disabled={isBusy(state) || action.busy}
          onClick={() => act(() => PanelUpdate.check())}
        >
          {checking ? 'Recherche...' : 'Rechercher une mise à jour'}
        </Button>
      </div>
      <Message error={action.error ?? failureText(failure)} />

      {!canInstall && (
        <>
          <SubHeading>Autorisation d’Android</SubHeading>
          <div className="setting panel-connection" id="update-permission">
            <div className="panel-connection-text">
              <span>Installer les mises à jour depuis Panel</span>
              <small>
                Ouvrez les réglages, activez « Autoriser cette source » (Installer des applis
                inconnues), puis revenez ici.
              </small>
            </div>
            <Button onClick={() => act(() => PanelUpdate.openInstallSettings())}>
              Ouvrir les réglages
            </Button>
          </div>
        </>
      )}

      <Candidate state={state} act={act} />

      <SubHeading>Options</SubHeading>
      <div className="setting" id="update-nightly">
        <div className="setting-label">
          <CheckBox
            id="update-nightly-cb"
            label={<span>Installer les nightly</span>}
            checked={nightly}
            disabled={status === 'installing'}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
              const enabled = e.target.checked;
              act(() => PanelUpdate.setNightly({ enabled }));
            }}
          />
          <InfoButton className="setting-tooltip">
            Versions d’essai, construites à chaque changement de Panel. Elles peuvent contenir des
            défauts. Panel installe alors la plus récente, nightly ou version stable.
          </InfoButton>
        </div>
        {waitsForRelease && (
          <span className="panel-muted">
            La version installée est une nightly. Android ne permet pas de revenir en arrière :
            Panel la garde et attend la prochaine version stable plus récente.
          </span>
        )}
      </div>
      <div className="setting panel-connection" id="update-notifications">
        <div className="panel-connection-text">
          <span>
            Notifications de mise à jour{' '}
            <Status ok={notifications === 'granted'}>
              {notifications === 'granted' ? 'Activées' : 'Désactivées'}
            </Status>
          </span>
          <small>
            {notifications === 'granted'
              ? 'Panel vous prévient quand une version est disponible, prête ou installée.'
              : 'Sans elles, cette page indique toujours les nouvelles versions.'}
          </small>
        </div>
        {notifications === 'prompt' && (
          <Button onClick={() => act(() => PanelUpdate.requestNotifications())}>Activer</Button>
        )}
        {notifications === 'denied' && (
          <Button onClick={() => act(() => PanelUpdate.openNotificationSettings())}>
            Ouvrir les réglages
          </Button>
        )}
      </div>
    </>
  );
}
