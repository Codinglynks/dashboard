import { isNativeApp, PanelApp } from './plugins';

let current: string | null = null;

/** Barres système, fond et écran de démarrage d'Android suivent le thème choisi (`auto` : celui du téléphone). */
export function syncNativeTheme(displayTheme: unknown): void {
  if (!isNativeApp()) return;
  const mode = displayTheme === 'dark' || displayTheme === 'light' ? displayTheme : 'auto';
  if (mode === current) return;
  current = mode;
  void PanelApp.setTheme({ mode }).catch(() => undefined);
}
