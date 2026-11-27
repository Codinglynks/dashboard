import { useState } from 'react';
import type { LoginResult } from '@panel/shared';
import { api } from '../api';
import { Button, ErrorBox, Field, useAction } from '../ui';

/**
 * Connexion / rattachement École Directe, QCM de double authentification inclus.
 * Le mot de passe reste en mémoire le temps de la saisie : il est renvoyé avec la réponse au QCM
 * et n'est jamais stocké côté serveur.
 */
export function EdForm({ mode, onDone }: { mode: 'login' | 'link'; onDone: () => void }) {
  const base = mode === 'login' ? '/api/auth/ecoledirecte' : '/api/ecoledirecte';
  const loginPath = mode === 'login' ? `${base}/login` : `${base}/link`;
  const mfaPath = mode === 'login' ? `${base}/mfa` : `${base}/link/mfa`;
  const [identifiant, setIdentifiant] = useState('');
  const [password, setPassword] = useState('');
  const [qcm, setQcm] = useState<{
    challengeId: string;
    question: string;
    propositions: string[];
  } | null>(null);
  const [choice, setChoice] = useState(0);
  const { busy, error, run } = useAction();

  const handle = (res: LoginResult | undefined) => {
    if (!res) return;
    if (res.status === 'ecoledirecte_mfa') {
      setQcm(res);
      setChoice(0);
    } else {
      setPassword('');
      onDone();
    }
  };

  if (qcm) {
    return (
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            handle(
              await api.post<LoginResult>(mfaPath, {
                challengeId: qcm.challengeId,
                choice,
                password,
              }),
            );
            return true;
          }).then((ok) => {
            // Une mauvaise réponse invalide le QCM (risque de blocage côté École Directe) : on recommence.
            if (!ok) setQcm(null);
          });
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
        <div className="btn-row">
          <Button variant="primary" type="submit" busy={busy}>
            Valider
          </Button>
          <Button type="button" onClick={() => setQcm(null)}>
            Recommencer
          </Button>
        </div>
      </form>
    );
  }

  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () =>
          handle(await api.post<LoginResult>(loginPath, { identifiant, password })),
        );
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
        hint="Transmis à École Directe uniquement, jamais enregistré."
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
        {mode === 'login' ? 'Se connecter avec École Directe' : 'Rattacher École Directe'}
      </Button>
    </form>
  );
}
