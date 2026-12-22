/** Éléments communs aux sous-pages des Paramètres, sur les classes d'EDP (`.split-heading`) et du panel. */
import type { ReactNode } from 'react';

export function SubHeading({ children }: { children: ReactNode }) {
  return (
    <div className="split-heading">
      <hr />
      <h3 className="heading">{children}</h3>
    </div>
  );
}

export function Status({ ok, children }: { ok: boolean | null; children: ReactNode }) {
  return (
    <span className={`panel-status${ok === true ? ' ok' : ok === false ? ' ko' : ''}`}>
      {children}
    </span>
  );
}
