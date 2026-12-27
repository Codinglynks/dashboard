/**
 * Application Android (apps/android, Capacitor). Tout ce dossier est sans effet sur le site et la PWA :
 * `isNativeApp()` n'est vrai que dans la WebView de l'application.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';
import type { FcmSubscriptionInput } from '@panel/shared';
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

/** Mise à jour intégrée (UpdatePlugin.kt). Son écran est natif : la page lit l'état et l'ouvre. */
export interface PanelUpdatePlugin {
  getState(): Promise<UpdateState>;
  /** `start` : passe aussitôt à l'étape suivante (téléchargement ou installation). */
  openScreen(options?: { start?: boolean }): Promise<void>;
  addListener(
    event: 'state',
    listener: (state: UpdateState) => void,
  ): Promise<PluginListenerHandle>;
}

export interface NativePushState {
  /** L'application a été construite avec un projet Firebase. */
  available: boolean;
  subscribed: boolean;
  notifications: 'granted' | 'prompt' | 'denied';
}

/** Alertes de Panel, reçues par Firebase (PushPlugin.kt). */
export interface PanelPushPlugin {
  getState(): Promise<NativePushState>;
  requestNotifications(): Promise<NativePushState>;
  subscribe(): Promise<FcmSubscriptionInput>;
  unsubscribe(): Promise<void>;
  /** Alerte touchée. */
  addListener(
    event: 'open',
    listener: (page: { url: string }) => void,
  ): Promise<PluginListenerHandle>;
}

export const PanelApp = registerPlugin<PanelAppPlugin>('PanelApp');
export const PanelUpdate = registerPlugin<PanelUpdatePlugin>('PanelUpdate');
export const PanelPush = registerPlugin<PanelPushPlugin>('PanelPush');

/** Le site est à jour avant l'application : une version plus ancienne n'a pas ce plugin. */
export const hasNativePush = (): boolean => Capacitor.isPluginAvailable('PanelPush');
