/**
 * Jeton École Directe du navigateur : gardé en sessionStorage (effacé à la fermeture de l'onglet),
 * jamais envoyé au serveur Panel. L'identifiant (non secret) est mémorisé pour pré-remplir le formulaire.
 */
const TOKEN_KEY = 'panel.ed.token';
const ID_KEY = 'panel.ed.identifiant';

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

export const edSession = {
  getToken: (): string | null => safe(() => sessionStorage.getItem(TOKEN_KEY), null),
  setToken: (t: string): void => safe(() => sessionStorage.setItem(TOKEN_KEY, t), undefined),
  clearToken: (): void => safe(() => sessionStorage.removeItem(TOKEN_KEY), undefined),
  getIdentifiant: (): string => safe(() => localStorage.getItem(ID_KEY) ?? '', ''),
  setIdentifiant: (v: string): void => safe(() => localStorage.setItem(ID_KEY, v), undefined),
};
