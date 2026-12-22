/**
 * Contexte d'EDP dont la messagerie est remplacée par une liste de conversations Gmail : l'Inbox et le
 * MessageReader d'EDP s'affichent alors sans modification.
 */
import { useContext, useMemo, type Context, type ReactNode } from 'react';
import type { EdpContextValue } from '../../edp/EdpProvider';
import type { EdpMail } from '../../edp/gmail-adapter';
import { AppContext as EdpAppContext } from '../../vendor/edp/App';

export const AppContext = EdpAppContext as unknown as Context<EdpContextValue>;

export function GmailEdpContext({
  mails,
  folder,
  loaded,
  children,
}: {
  mails: EdpMail[];
  folder: string;
  /** Faux : l'Inbox affiche ses lignes de chargement. */
  loaded: boolean;
  children: ReactNode;
}) {
  const edp = useContext(AppContext);
  const value = useMemo(() => {
    const store = (data: unknown) => ({ get: () => data, set: () => undefined });
    // « Marquer comme non lu » de l'Inbox d'EDP appelle `set` sur la liste elle-même.
    const messages = store(Object.assign([...mails], { set: () => undefined }));
    const folders = store([{ id: folder, name: folder, fetched: loaded }]);
    return {
      ...edp,
      useUserData: (key?: string) =>
        key === 'sortedMessages'
          ? messages
          : key === 'messageFolders'
            ? folders
            : edp.useUserData(key),
    };
  }, [edp, mails, folder, loaded]);
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
