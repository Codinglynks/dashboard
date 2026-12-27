/**
 * Application Android (apps/android, Capacitor). Tout ce dossier est sans effet sur le site et la PWA :
 * `isNativeApp()` n'est vrai que dans la WebView de l'application.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';
import type { UpdateState } from './update';

export const isNativeApp = (): boolean => Capacitor.isNativePlatform();

/** Fichiers, impression et thème (PanelPlugin.kt). */
export interface PanelAppPlugin {
  setTheme(options: { mode: string }): Promise<void>;
  openInBrowser(options: { url: string }): Promise<void>;
  beginFile(options: { name: string; type: string }): Promise<{ id: string }>;
  appendFile(options: { id: string; data: string }): Promise<void>;
  finishFile(options: { id: string }): Promise<{ saved: boolean }>;
  openFile(options: { id: string }): Promise<void>;
  /** Résolus quand l'écran d'impression d'Android est fermé. */
  printPage(options: { title: string }): Promise<void>;
  printHtml(options: { title: string; html: string }): Promise<void>;
}

/** Mise à jour intégrée (UpdatePlugin.kt). */
export interface PanelUpdatePlugin {
  getState(): Promise<UpdateState>;
  check(): Promise<void>;
  install(): Promise<void>;
  setNightly(options: { enabled: boolean }): Promise<void>;
  openInstallSettings(): Promise<void>;
  requestNotifications(): Promise<UpdateState>;
  openNotificationSettings(): Promise<void>;
  addListener(
    event: 'state',
    listener: (state: UpdateState) => void,
  ): Promise<PluginListenerHandle>;
  /** Notification de mise à jour touchée. */
  addListener(event: 'open', listener: () => void): Promise<PluginListenerHandle>;
}

export const PanelApp = registerPlugin<PanelAppPlugin>('PanelApp');
export const PanelUpdate = registerPlugin<PanelUpdatePlugin>('PanelUpdate');
