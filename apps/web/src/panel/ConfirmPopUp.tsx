/**
 * Confirmation avant une action irréversible, à la place de la boîte du navigateur : PopUp d'EDP
 * (bottom sheet sous 767,98px) avec les boutons « Annuler » et d'action, le style d'avertissement
 * d'EDP pour les actions destructives. `useConfirm` garde les appels simples : `await confirm(...)`.
 */
import { useCallback, useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from '../edp/components';
import { PanelModal } from './ui';

export interface ConfirmOptions {
  title?: string;
  confirmLabel?: string;
  /** Action destructive : le bouton de confirmation prend la couleur d'erreur d'EDP. */
  danger?: boolean;
}

interface ConfirmRequest extends ConfirmOptions {
  message: string;
  resolve: (confirmed: boolean) => void;
}

export function ConfirmPopUp({
  title = 'Confirmation',
  message,
  confirmLabel = 'Confirmer',
  danger = false,
  onConfirm,
  onCancel,
}: ConfirmOptions & { message: string; onConfirm: () => void; onCancel: () => void }) {
  return (
    <PanelModal onClose={onCancel}>
      <h2>{title}</h2>
      <p className="panel-muted">{message}</p>
      <div className="panel-pop-up-buttons">
        <Button autoFocus onClick={onCancel}>
          Annuler
        </Button>
        <Button className={danger ? 'panel-danger-button' : ''} onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </PanelModal>
  );
}

/** Renvoie `confirm(message, options)` (promesse résolue par le choix) et la fenêtre à rendre dans la page. */
export function useConfirm(): {
  confirm: (message: string, options?: ConfirmOptions) => Promise<boolean>;
  confirmPopUp: ReactNode;
} {
  const [request, setRequest] = useState<ConfirmRequest | null>(null);

  const confirm = useCallback(
    (message: string, options: ConfirmOptions = {}) =>
      new Promise<boolean>((resolve) => {
        setRequest((previous) => {
          previous?.resolve(false);
          return { ...options, message, resolve };
        });
      }),
    [],
  );

  const settle = (confirmed: boolean) => {
    request?.resolve(confirmed);
    setRequest(null);
  };

  return {
    confirm,
    confirmPopUp: request && (
      <ConfirmPopUp
        title={request.title}
        message={request.message}
        confirmLabel={request.confirmLabel}
        danger={request.danger}
        onConfirm={() => settle(true)}
        onCancel={() => settle(false)}
      />
    ),
  };
}
