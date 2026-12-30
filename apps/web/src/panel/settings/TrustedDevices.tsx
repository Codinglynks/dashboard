/** Appareils de confiance d'un administrateur : liste, ajout avec un code TOTP, retrait. */
import { useEffect, useState } from 'react';
import type { TrustedDevice, TrustedDevicesResponse } from '@panel/shared';
import { api } from '../../api';
import { Button } from '../../edp/components';
import { fmtDateTime } from '../../format';
import { useSession } from '../../session';
import {
  canTrustDevice,
  rememberDevice,
  rememberedDevice,
  trustThisDevice,
} from '../auth/trustedDevice';
import { TotpCodePopUp } from '../auth/TotpPopUp';
import { useConfirm } from '../ConfirmPopUp';
import { PanelError, PanelLoading, useAction, useLoad } from '../ui';
import { Message } from './SecurityForms';

export function TrustedDevices() {
  const { updateUser } = useSession();
  const loaded = useLoad(() => api.get<TrustedDevicesResponse>('/api/account/trusted-devices'));
  const action = useAction();
  const { confirm, confirmPopUp } = useConfirm();
  const [supported, setSupported] = useState<boolean | null>(null);
  const [adding, setAdding] = useState(false);
  const [ok, setOk] = useState<string | null>(null);
  useEffect(() => {
    void canTrustDevice().then(setSupported);
  }, []);

  if (loaded.loading && !loaded.data) return <PanelLoading />;
  if (loaded.error || !loaded.data)
    return <PanelError error={loaded.error} onRetry={() => void loaded.reload()} />;
  const { devices } = loaded.data;
  const here = rememberedDevice();
  const known = devices.some((d) => d.id === here);

  const remove = async (device: TrustedDevice) => {
    const confirmed = await confirm(
      `Retirer « ${device.name} » ? Le panel Admin n’acceptera plus cet appareil.`,
      { confirmLabel: 'Retirer', danger: true },
    );
    if (!confirmed) return;
    setOk(null);
    void action.run(async () => {
      await api.del(`/api/account/trusted-devices/${device.id}`);
      if (device.id === here) rememberDevice(null);
      updateUser({ hasTrustedDevice: devices.length > 1 });
      await loaded.reload();
    });
  };

  return (
    <div className="panel-form panel-settings-form">
      <p className="panel-muted">
        Un appareil de confiance ouvre le panel Admin avec son empreinte ou son code de
        déverrouillage, sans code à 6 chiffres. Sa clé ne le quitte jamais : elle n’est ni
        synchronisée, ni enregistrée dans un gestionnaire de mots de passe.
      </p>
      {devices.length > 0 && (
        <ul className="panel-identities">
          {devices.map((device) => (
            <li key={device.id} className="panel-identity">
              <div>
                <strong>
                  {device.name}
                  {device.id === here && ' (cet appareil)'}
                </strong>
                <span className="panel-muted">
                  ajouté le {fmtDateTime(device.createdAt)}
                  {device.lastUsedAt && ` · utilisé le ${fmtDateTime(device.lastUsedAt)}`}
                </span>
              </div>
              <Button
                className="panel-danger-button"
                disabled={action.busy}
                onClick={() => void remove(device)}
              >
                Retirer
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Message error={action.error} ok={ok} />
      {supported === false && (
        <p className="panel-muted">
          L’ajout se fait depuis un téléphone ou une tablette Android, dans Chrome ou dans
          l’application Panel. Un iPhone ou un ordinateur ne peut pas prouver que la clé reste sur
          lui : utilisez votre code.
        </p>
      )}
      {supported && !known && (
        <div>
          <Button onClick={() => setAdding(true)}>Faire confiance à cet appareil</Button>
        </div>
      )}
      {adding && (
        <TotpCodePopUp
          explanation="Saisissez un code de votre application d'authentification, puis validez avec l'empreinte ou le code de votre téléphone. Un code ne sert qu'une fois."
          onClose={() => setAdding(false)}
          onSubmit={async (code) => {
            const device = await trustThisDevice(code);
            setAdding(false);
            setOk(`« ${device.name} » est maintenant un appareil de confiance.`);
            updateUser({ hasTrustedDevice: true });
            await loaded.reload();
          }}
        />
      )}
      {confirmPopUp}
    </div>
  );
}
