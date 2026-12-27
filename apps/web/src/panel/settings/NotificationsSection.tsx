/** Paramètres › Notifications : abonnement de cet appareil et choix des alertes, avec les cases des réglages d'EDP. */
import { useState } from 'react';
import { PUSH_REMINDER_HOUR } from '@panel/shared';
import type { PushKind, PushStatus } from '@panel/shared';
import { api } from '../../api';
import { Button, CheckBox, InfoButton } from '../../edp/components';
import { useIntegrations } from '../AppShell';
import { disablePush, enablePush, readPushDevice } from '../push/device';
import type { PushDevice } from '../push/device';
import { PanelError, PanelLoading, useAction, useLoad } from '../ui';
import { Message } from './SecurityForms';
import { SubHeading } from './SettingsParts';
import { isNativeApp } from '../native/plugins';

const ANDROID = /android/i.test(navigator.userAgent);

const DEVICE_HELP: Partial<Record<PushDevice, string>> = {
  unsupported: isNativeApp()
    ? 'Ces notifications ne sont pas disponibles dans cette version de l’application. Mettez-la à jour, ou activez-les depuis le site de Panel, dans votre navigateur.'
    : 'Ce navigateur ne permet pas les notifications. Sur iPhone et iPad, ajoutez d’abord Panel à l’écran d’accueil.',
  blocked: isNativeApp()
    ? 'Les notifications de Panel sont bloquées. Autorisez-les dans les paramètres d’Android (Applications › Panel › Notifications), puis rouvrez Panel.'
    : ANDROID
      ? 'Les notifications de Panel sont bloquées. Autorisez-les dans les paramètres d’Android (Applications › Panel › Notifications), ou dans Chrome (Paramètres des sites › Notifications) si Panel n’est pas installé, puis rouvrez Panel.'
      : 'Les notifications de Panel sont bloquées. Autorisez-les dans les réglages du navigateur pour ce site, puis rechargez la page.',
};

export function NotificationsSection() {
  const { user, edAccount, google } = useIntegrations();
  const loaded = useLoad(async () => {
    const [status, device] = await Promise.all([
      api.get<PushStatus>('/api/push'),
      readPushDevice(),
    ]);
    return { status, device };
  });
  const toggle = useAction();
  const settings = useAction();
  const test = useAction();
  const [ok, setOk] = useState<string | null>(null);

  if (loaded.loading && !loaded.data) return <PanelLoading />;
  if (loaded.error || !loaded.data) {
    return <PanelError error={loaded.error} onRetry={() => void loaded.reload()} />;
  }
  const { status, device } = loaded.data;

  const sendTest = () => api.post('/api/push/test');
  const setDevice = (enabled: boolean) =>
    toggle.run(async () => {
      setOk(null);
      const next = enabled ? await enablePush(user.id) : await disablePush();
      loaded.setData({ status, device: next });
      // Confirme sur l'appareil que tout fonctionne ; le bouton « Tester » donne l'erreur éventuelle.
      if (enabled && next === 'on') await sendTest().catch(() => undefined);
    });
  const setKind = (kind: PushKind, enabled: boolean) =>
    settings.run(async () => {
      const show = (value: boolean) =>
        loaded.setData((old = loaded.data!) => ({
          ...old,
          status: { ...old.status, settings: { ...old.status.settings, [kind]: value } },
        }));
      show(enabled);
      try {
        await api.patch('/api/push/settings', { [kind]: enabled });
      } catch (err) {
        show(!enabled);
        throw err;
      }
    });

  const kindBox = (kind: PushKind, label: string) => (
    <CheckBox
      id={`push-${kind}`}
      label={<span>{label}</span>}
      checked={status.settings[kind]}
      onChange={(e: React.ChangeEvent<HTMLInputElement>) => void setKind(kind, e.target.checked)}
    />
  );

  return (
    <>
      <div className="setting" id="push-device">
        <CheckBox
          id="push-device-cb"
          label={<span>Activer les notifications sur cet appareil</span>}
          checked={device === 'on'}
          disabled={toggle.busy || device === 'unsupported' || device === 'blocked'}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => void setDevice(e.target.checked)}
        />
        {DEVICE_HELP[device] && <span className="panel-muted">{DEVICE_HELP[device]}</span>}
      </div>
      <Message error={toggle.error} />

      {device === 'on' && (
        <>
          <div className="setting" id="push-test">
            <span>Envoyer une notification d’essai</span>
            <Button
              state={test.busy ? 'submitting' : ''}
              disabled={test.busy}
              onClick={() => {
                setOk(null);
                void test.run(async () => {
                  await sendTest();
                  setOk('Notification envoyée.');
                });
              }}
            >
              Tester
            </Button>
          </div>
          <Message error={test.error} ok={ok} />
        </>
      )}

      <SubHeading>Alertes</SubHeading>
      {edAccount?.linked && (
        <div className="setting" id="push-grades-setting">
          <div className="setting-label">
            {kindBox('grades', 'Nouvelles notes')}
            <InfoButton className="setting-tooltip">
              Matière et intitulé sont affichés, jamais la note.
            </InfoButton>
          </div>
        </div>
      )}
      {edAccount?.linked && (
        <div className="setting" id="push-homework-setting">
          <div className="setting-label">
            {kindBox('homework', 'Nouveaux devoirs')}
            <InfoButton className="setting-tooltip">
              Devoirs et contrôles ajoutés au cahier de textes, avec la matière et l’échéance.
            </InfoButton>
          </div>
        </div>
      )}
      {google?.features.gmail && (
        <div className="setting" id="push-mails-setting">
          <div className="setting-label">
            {kindBox('mails', 'Nouveaux mails')}
            <InfoButton className="setting-tooltip">
              Mails non lus de la boîte de réception Gmail, sans les promotions, les réseaux sociaux
              et les forums.
            </InfoButton>
          </div>
        </div>
      )}
      <div className="setting" id="push-reminder-setting">
        <div className="setting-label">
          {kindBox('reminder', 'Rappel du soir')}
          <InfoButton className="setting-tooltip">
            Contrôles et devoirs École Directe, et tâches à faire pour le lendemain. Envoyé à partir
            de {PUSH_REMINDER_HOUR} h, seulement s’il y a quelque chose à rappeler.
          </InfoButton>
        </div>
      </div>
      <Message error={settings.error} />
      <p className="panel-muted">
        Ces choix valent pour tous vos appareils. Les alertes peuvent arriver avec un peu de retard
        : Panel vérifie vos comptes à intervalles réguliers.
      </p>
    </>
  );
}
