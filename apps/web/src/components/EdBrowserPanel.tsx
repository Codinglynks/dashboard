import { useEffect, useState } from 'react';
import type { EdBrowserContext, EdStatus } from '@panel/shared';
import type { EdAccount, FaToken } from '@panel/shared';
import { api, errorMessage } from '../api';
import {
  ED_ERROR_MESSAGES,
  EdBrowserError,
  edAnswerQcm,
  edGetQcm,
  edLogin,
  type EdQcm,
} from '../ed/client';
import { edSession } from '../ed/session';
import { syncEdFromBrowser } from '../ed/sync';
import { fmtDateTime } from '../format';
import { Alert, Badge, Button, ErrorBox, Field, useAction } from '../ui';

function explain(err: unknown): string {
  return err instanceof EdBrowserError ? ED_ERROR_MESSAGES[err.code] : errorMessage(err);
}

export interface LoginDone {
  account: EdAccount;
  fa?: FaToken;
}

/**
 * Connexion à École Directe depuis le navigateur (QCM inclus). Le mot de passe ne quitte jamais
 * le navigateur : il est envoyé directement à École Directe et n'est pas conservé.
 */
export function BrowserLogin({
  fa,
  onDone,
}: {
  fa?: FaToken | null;
  onDone: (r: LoginDone) => Promise<void>;
}) {
  const [identifiant, setIdentifiant] = useState(edSession.getIdentifiant());
  const [password, setPassword] = useState('');
  const [qcm, setQcm] = useState<EdQcm | null>(null);
  const [choice, setChoice] = useState(0);
  const { busy, error, run, setError } = useAction();

  const finish = async (account: EdAccount, token: string, newFa?: FaToken) => {
    edSession.setToken(token);
    edSession.setIdentifiant(identifiant);
    setPassword('');
    setQcm(null);
    await onDone({ account, fa: newFa ?? fa ?? undefined });
  };

  const login = () =>
    run(async () => {
      try {
        const res = await edLogin(identifiant, password, fa ? [fa] : []);
        if (res.kind === 'ok') return finish(res.account, res.token);
        setQcm(await edGetQcm(res.token));
        setChoice(0);
      } catch (err) {
        setError(explain(err));
      }
    });

  const answer = () =>
    run(async () => {
      if (!qcm) return;
      try {
        const newFa = await edAnswerQcm(qcm.token, qcm.rawPropositions[choice] ?? '');
        const res = await edLogin(identifiant, password, [newFa]);
        if (res.kind !== 'ok') throw new EdBrowserError('mfa_failed');
        await finish(res.account, res.token, newFa);
      } catch (err) {
        // Une mauvaise réponse invalide le QCM (risque de blocage côté École Directe) : on recommence.
        setQcm(null);
        setError(explain(err));
      }
    });

  if (qcm) {
    return (
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void answer();
        }}
      >
        <strong>{qcm.question}</strong>
        {qcm.propositions.map((p, i) => (
          <label key={i} className="row">
            <input type="radio" name="qcm" checked={choice === i} onChange={() => setChoice(i)} />
            <span>{p}</span>
          </label>
        ))}
        <ErrorBox error={error} />
        <Button variant="primary" type="submit" busy={busy}>
          Valider
        </Button>
      </form>
    );
  }
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        void login();
      }}
    >
      <Field label="Identifiant École Directe">
        <input
          value={identifiant}
          onChange={(e) => setIdentifiant(e.target.value)}
          autoComplete="username"
          required
        />
      </Field>
      <Field
        label="Mot de passe École Directe"
        hint="Envoyé directement à École Directe par votre navigateur : jamais au serveur Panel, jamais enregistré."
      >
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          required
        />
      </Field>
      <ErrorBox error={error} />
      <Button variant="primary" type="submit" busy={busy}>
        Se connecter à École Directe
      </Button>
    </form>
  );
}

/** Rattachement et synchronisation École Directe depuis le navigateur (extension anti-CORS requise). */
export function EdBrowserPanel({
  status,
  onChanged,
}: {
  status: EdStatus | null;
  onChanged: () => void;
}) {
  const [msg, setMsg] = useState<string | null>(null);
  const [relogin, setRelogin] = useState(false);
  const sync = useAction();
  const student = useAction();
  const linked = status?.linked && status.mode === 'browser';
  const hasToken = Boolean(edSession.getToken());

  const link = async ({ account, fa }: LoginDone) => {
    await api.post('/api/ecoledirecte/link-browser', {
      account: {
        id: account.id,
        accountType: account.accountType,
        displayName: account.displayName,
        students: account.students,
      },
      ...(fa ? { fa } : {}),
    });
    setRelogin(false);
    onChanged();
    try {
      const r = await syncEdFromBrowser();
      if (r.status === 'ok') setMsg(`${r.homework} devoir(s) et ${r.grades} note(s) synchronisés.`);
      if (r.status === 'student_required')
        setMsg('Choisissez l’élève à afficher, puis synchronisez.');
    } catch (err) {
      setMsg(explain(err));
    }
    onChanged();
  };

  const runSync = () =>
    sync.run(async () => {
      setMsg(null);
      try {
        const r = await syncEdFromBrowser();
        if (r.status === 'ok')
          setMsg(`${r.homework} devoir(s) et ${r.grades} note(s) synchronisés.`);
        else if (r.status === 'needs_login') setRelogin(true);
        else if (r.status === 'student_required') setMsg('Choisissez d’abord l’élève à afficher.');
        onChanged();
      } catch (err) {
        sync.setError(explain(err));
      }
    });

  // Le jeton « appareil de confiance » (QCM déjà passé) est fourni par le serveur au propriétaire.
  const [fa, setFa] = useState<FaToken | null>(null);
  useEffect(() => {
    if (!linked) return;
    api
      .get<EdBrowserContext>('/api/ecoledirecte/browser-context')
      .then((c) => setFa(c.fa))
      .catch(() => undefined);
  }, [linked]);

  return (
    <>
      <Alert tone="info">
        Les requêtes vers École Directe partent de <strong>votre navigateur</strong> (École Directe
        bloque les serveurs Cloudflare). Activez votre extension anti-CORS pour{' '}
        <code>api.ecoledirecte.com</code> uniquement.
      </Alert>

      {!linked && <BrowserLogin fa={fa} onDone={link} />}

      {linked && status && (
        <>
          <p className="empty">
            Compte : <strong>{status.displayName}</strong>{' '}
            {hasToken ? (
              <Badge tone="ok">navigateur connecté</Badge>
            ) : (
              <Badge tone="warn">reconnexion requise</Badge>
            )}
          </p>
          {status.students.length > 1 && (
            <Field label="Élève affiché">
              <select
                value={status.selectedStudentId ?? ''}
                onChange={(e) =>
                  void student.run(async () => {
                    await api.put('/api/ecoledirecte/student', {
                      studentId: Number(e.target.value),
                    });
                    onChanged();
                  })
                }
              >
                <option value="" disabled>
                  Choisir…
                </option>
                {status.students.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.name}
                    {st.className ? ` (${st.className})` : ''}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <div className="meta">
            Dernière synchro : {status.lastSyncAt ? fmtDateTime(status.lastSyncAt) : 'jamais'}
            {status.lastStatus === 'ok' && <Badge tone="ok">OK</Badge>}
          </div>
          {msg && <Alert tone="ok">{msg}</Alert>}
          <ErrorBox error={sync.error ?? student.error} />
          <div className="btn-row">
            <Button variant="primary" busy={sync.busy} onClick={() => void runSync()}>
              Synchroniser
            </Button>
            <Button onClick={() => setRelogin(!relogin)}>Se reconnecter</Button>
          </div>
          {relogin && <BrowserLogin fa={fa} onDone={link} />}
          <p className="empty">
            La synchro automatique se fait à l'ouverture de l'application (si la dernière date de
            plus de 30 min) tant que cet onglet est connecté à École Directe. Le cron du serveur ne
            synchronise pas ces comptes.
          </p>
        </>
      )}
      {msg && !linked && <Alert tone="ok">{msg}</Alert>}
    </>
  );
}
