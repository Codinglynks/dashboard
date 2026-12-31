/**
 * Paramètres › Connexions › Assistant IA : l'utilisateur relie une IA avec sa propre clé API, ou choisit l'IA sans clé,
 * pour l'analyse des mails à répondre. La clé est enregistrée chiffrée par l'API et n'est jamais renvoyée.
 */
import { useState } from 'react';
import {
  AI_KEYLESS_PROVIDER,
  AI_PROVIDER_INFO,
  AI_PROVIDERS,
  AI_TERMS_CHECKED,
} from '@panel/shared';
import type { AiModelsResponse, AiProvider, AiSettings, AiSettingsResponse } from '@panel/shared';
import { api } from '../../api';
import { Button, DropDownMenu, TextInput } from '../../edp/components';
import { useIntegrations } from '../AppShell';
import { useConfirm } from '../ConfirmPopUp';
import { PanelError, PanelLoading, useAction, useLoad } from '../ui';
import { Message } from './SecurityForms';

const KEYLESS_QUOTA =
  'La limite de l’IA gratuite est atteinte. L’analyse reprendra automatiquement dès que possible.';
const STATUS_ERRORS: Partial<Record<AiSettings['status'], string>> = {
  invalid_key: 'Le fournisseur refuse cette clé : enregistrez-en une nouvelle.',
  quota:
    'Quota ou crédit épuisé chez le fournisseur. L’analyse reprendra automatiquement dès que possible.',
  error: 'La dernière analyse a échoué. Elle sera relancée automatiquement.',
};

/** Usage des données par le fournisseur : l'offre de la clé n'est pas connue, les deux cas sont donnés. */
function ProviderPrivacy({ provider }: { provider: AiProvider }) {
  const info = AI_PROVIDER_INFO[provider];
  return (
    <div className="setting panel-setting-column panel-ai-privacy" id="panel-ai-privacy">
      <p>
        L’expéditeur, l’objet et le début de vos mails sont transmis à {info.name}, ainsi que
        l’énoncé d’un contrôle quand vous demandez des objectifs de révision.{' '}
        {info.paid
          ? 'Usage de vos données selon l’offre de votre clé\u00a0:'
          : 'Votre navigateur les envoie directement, sans clé ni compte. Usage de vos données\u00a0:'}
      </p>
      <ul>
        <li>
          <strong>Gratuit</strong>&nbsp;: {info.free}
        </li>
        {info.paid && (
          <li>
            <strong>Payant</strong>&nbsp;: {info.paid}
          </li>
        )}
        <li>
          <strong>Conservation</strong>&nbsp;: {info.retention}
        </li>
      </ul>
      <p>
        Vérifié en {AI_TERMS_CHECKED}, ces conditions peuvent changer&nbsp;:{' '}
        <a className="panel-link" href={info.privacyUrl} target="_blank" rel="noopener noreferrer">
          conditions de {info.name}
        </a>
        .
      </p>
    </div>
  );
}

function ModelSetting({
  settings,
  onChange,
}: {
  settings: AiSettings;
  onChange: (settings: AiSettings | null) => void;
}) {
  const loaded = useLoad(
    () => api.get<AiModelsResponse>('/api/ai/models'),
    [settings.provider, settings.status === 'invalid_key'],
  );
  const action = useAction();
  const models = loaded.data?.models ?? [];
  const options = models.some((m) => m.id === settings.model)
    ? models
    : [{ id: settings.model, name: settings.model }, ...models];
  return (
    <>
      <div className="setting">
        <span>Modèle</span>
        <DropDownMenu
          name="panel-ai-model"
          options={options.map((m) => m.id)}
          displayedOptions={options.map((m) => m.name)}
          selected={settings.model}
          onChange={(model: string) =>
            void action.run(async () => {
              onChange((await api.patch<AiSettingsResponse>('/api/ai', { model })).settings);
            })
          }
        />
      </div>
      <Message error={action.error ?? (loaded.error ? 'Liste des modèles indisponible.' : null)} />
    </>
  );
}

function KeyForm({
  provider,
  onSaved,
}: {
  provider: AiProvider;
  onSaved: (settings: AiSettings | null) => void;
}) {
  const [apiKey, setApiKey] = useState('');
  const action = useAction();
  return (
    <>
      <form
        className="setting panel-setting-form"
        id="panel-ai-key"
        onSubmit={(e) => {
          e.preventDefault();
          void action.run(async () => {
            const res = await api.put<AiSettingsResponse>('/api/ai', { provider, apiKey });
            setApiKey('');
            onSaved(res.settings);
          });
        }}
      >
        <label className="panel-setting-label" htmlFor="panel-ai-key-input">
          Clé API
        </label>
        <TextInput
          id="panel-ai-key-input"
          textType="password"
          placeholder="Clé API"
          aria-label="Clé API"
          autoComplete="off"
          enterKeyHint="done"
          value={apiKey}
          isRequired={true}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setApiKey(e.target.value)}
        />
        <Button
          buttonType="submit"
          state={action.busy ? 'submitting' : ''}
          disabled={action.busy || !apiKey.trim()}
        >
          Enregistrer
        </Button>
      </form>
      <Message error={action.error} />
      <p className="panel-muted">
        Créez une clé sur{' '}
        <a
          className="panel-link"
          href={AI_PROVIDER_INFO[provider].keyUrl ?? undefined}
          target="_blank"
          rel="noopener noreferrer"
        >
          le site du fournisseur
        </a>
        . L’usage est facturé sur votre compte chez lui.
      </p>
    </>
  );
}

/** IA sans clé : rien à saisir, l'analyse se fait dans le navigateur. */
function KeylessForm({ onSaved }: { onSaved: (settings: AiSettings | null) => void }) {
  const action = useAction();
  return (
    <>
      <div className="setting">
        <span>Utiliser cette IA</span>
        <Button
          state={action.busy ? 'submitting' : ''}
          disabled={action.busy}
          onClick={() =>
            void action.run(async () => {
              const provider = AI_KEYLESS_PROVIDER;
              onSaved((await api.put<AiSettingsResponse>('/api/ai', { provider })).settings);
            })
          }
        >
          Activer
        </Button>
      </div>
      <Message error={action.error} />
    </>
  );
}

export function AiSection() {
  const { google } = useIntegrations();
  const loaded = useLoad(() => api.get<AiSettingsResponse>('/api/ai'));
  const [choice, setChoice] = useState<AiProvider | null>(null);
  const [replacing, setReplacing] = useState(false);
  const [ok, setOk] = useState<string | null>(null);
  const action = useAction();
  const { confirm, confirmPopUp } = useConfirm();

  if (loaded.loading && !loaded.data) return <PanelLoading />;
  if (loaded.error || !loaded.data) {
    return <PanelError error={loaded.error} onRetry={() => void loaded.reload()} />;
  }
  const { settings } = loaded.data;
  const provider = choice ?? settings?.provider ?? AI_PROVIDERS[0];
  const linked = settings?.provider === provider ? settings : null;
  const keyless = provider === AI_KEYLESS_PROVIDER;
  const setSettings = (next: AiSettings | null) => loaded.setData({ settings: next });

  return (
    <>
      <p className="panel-muted">
        Facultatif. Reliez une IA, avec votre propre clé API ou gratuitement avec OVHcloud, pour
        repérer les mails qui attendent une réponse, le temps nécessaire et la date limite, et pour
        proposer un objectif à chaque séance de révision. Sans IA, Panel se base sur les
        destinataires, les réponses déjà envoyées et les mots-clés.
      </p>
      {!google?.features.gmail && (
        <p className="panel-muted">
          Pour l’analyse de vos mails, connectez d’abord Gmail (lecture).
        </p>
      )}
      <div className="setting panel-ai-provider">
        <span>IA</span>
        <DropDownMenu
          name="panel-ai-provider"
          options={[...AI_PROVIDERS]}
          displayedOptions={AI_PROVIDERS.map((p) => AI_PROVIDER_INFO[p].name)}
          selected={provider}
          onChange={(v: AiProvider) => {
            setOk(null);
            setReplacing(false);
            setChoice(v);
          }}
        />
      </div>
      <ProviderPrivacy provider={provider} />
      {keyless && (
        <p className="panel-muted">
          OVHcloud limite cet accès à deux requêtes par minute et à 1000 caractères par requête.
          Seul le début de chaque mail est lu, et l’analyse avance mail par mail tant que Gmail est
          ouvert dans Panel.
        </p>
      )}
      {linked && keyless && (
        <>
          <div className="setting">
            <span>
              État <span className="panel-status ok">Activée</span>
            </span>
          </div>
          <Message
            error={linked.status === 'quota' ? KEYLESS_QUOTA : STATUS_ERRORS[linked.status]}
          />
        </>
      )}
      {linked && !keyless && (
        <>
          <div className="setting">
            <span>
              Clé API{' '}
              <span className={`panel-status ${linked.status === 'invalid_key' ? 'ko' : 'ok'}`}>
                {linked.status === 'invalid_key' ? 'Refusée' : 'Enregistrée'}
              </span>
            </span>
            <Button onClick={() => setReplacing(!replacing)}>
              {replacing ? 'Annuler' : 'Remplacer'}
            </Button>
          </div>
          <Message error={STATUS_ERRORS[linked.status]} />
        </>
      )}
      {settings && !linked && (
        <p className="panel-muted">
          {AI_PROVIDER_INFO[settings.provider].name} est relié :{' '}
          {keyless ? 'activer cette IA' : 'enregistrer une clé'} le remplace.
        </p>
      )}
      {keyless && !linked && (
        <KeylessForm
          onSaved={(next) => {
            setSettings(next);
            setChoice(null);
            setOk('IA activée. Vos mails seront analysés à l’ouverture de Gmail.');
          }}
        />
      )}
      {!keyless && (!linked || replacing) && (
        <KeyForm
          key={provider}
          provider={provider}
          onSaved={(next) => {
            setSettings(next);
            setChoice(null);
            setReplacing(false);
            setOk('Clé enregistrée. Vos mails seront analysés à l’ouverture de Gmail.');
          }}
        />
      )}
      {linked && !keyless && linked.status !== 'invalid_key' && (
        <ModelSetting key={linked.provider} settings={linked} onChange={setSettings} />
      )}
      {linked && (
        <div className="setting">
          <span>{keyless ? 'Désactiver et supprimer' : 'Supprimer la clé et'} les analyses</span>
          <Button
            className="panel-danger-button"
            disabled={action.busy}
            onClick={async () => {
              if (
                !(await confirm(
                  keyless
                    ? 'Désactiver l’IA et supprimer les analyses de vos mails ?'
                    : 'Supprimer la clé API et les analyses de vos mails ?',
                  { confirmLabel: keyless ? 'Désactiver' : 'Supprimer', danger: true },
                ))
              ) {
                return;
              }
              void action.run(async () => {
                await api.del('/api/ai');
                setSettings(null);
                setReplacing(false);
                setOk(keyless ? 'IA désactivée.' : 'Clé supprimée.');
              });
            }}
          >
            {keyless ? 'Désactiver' : 'Supprimer'}
          </Button>
        </div>
      )}
      <Message error={action.error} ok={ok} />
      {confirmPopUp}
    </>
  );
}
