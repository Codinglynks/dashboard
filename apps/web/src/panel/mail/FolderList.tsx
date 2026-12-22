/** Libellés Gmail présentés comme la liste des dossiers de la messagerie d'EDP. */
import type { ReactNode } from 'react';
import type { MailLabel, MailLabelKind } from '@panel/shared';
import { ArchiveIcon, DeleteIcon, FolderIcon, InboxIcon, SendIcon } from '../../edp/components';

const ICONS: Record<MailLabelKind, typeof FolderIcon> = {
  inbox: InboxIcon,
  sent: SendIcon,
  archive: ArchiveIcon,
  trash: DeleteIcon,
  user: FolderIcon,
};

export function FolderList({
  labels,
  selected,
  lockSelected = false,
  onSelect,
  children,
}: {
  labels: MailLabel[];
  selected: string;
  /** Le dossier courant n'est pas une destination possible (« Changer de dossier »). */
  lockSelected?: boolean;
  onSelect: (id: string) => void;
  children?: ReactNode;
}) {
  return (
    <ul className="folders-container panel-mail-folders">
      {labels.map((l) => {
        const Icon = ICONS[l.kind];
        const locked = lockSelected && l.id === selected;
        return (
          <li key={l.id} className={`folder-button-container${locked ? ' not-allowed' : ''}`}>
            <button
              type="button"
              onClick={() => onSelect(l.id)}
              disabled={locked}
              className={`folder-button${l.id === selected ? ' selected-folder' : ''}${locked ? ' cannot-click' : ''}`}
            >
              <Icon className="folder-icon-tooltip" />
              <span className="panel-mail-folder-name">{l.name}</span>
            </button>
          </li>
        );
      })}
      {children}
    </ul>
  );
}
