/** Sous-pages des Paramètres (`/app/:userId/settings/:section`). Sans React, pour être testé seul. */
export const SETTINGS_SECTIONS = [
  { id: 'affichage', title: 'Affichage' },
  { id: 'general', title: 'Général' },
  { id: 'notifications', title: 'Notifications' },
  { id: 'connexions', title: 'Connexions' },
  { id: 'temps-libre', title: 'Temps libre' },
  { id: 'securite', title: 'Compte et sécurité' },
  { id: 'raccourcis', title: 'Raccourcis clavier' },
  { id: 'avance', title: 'Avancé' },
  // Application Android seulement (panel/native).
  { id: 'mise-a-jour', title: 'Mise à jour', nativeOnly: true },
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];
export type SettingsSectionId = SettingsSection['id'];

/** Sous-pages proposées sur le site (`native` faux) ou dans l'application Android. */
export function visibleSections(native: boolean): SettingsSection[] {
  return SETTINGS_SECTIONS.filter((section) => native || !('nativeOnly' in section));
}

export function findSection(id: string | undefined): SettingsSection | undefined {
  return SETTINGS_SECTIONS.find((section) => section.id === id);
}

/** Anciens liens vers une ancre de la page unique (`/settings#connexions`). */
export function sectionFromHash(hash: string): SettingsSectionId | undefined {
  const anchor = hash.replace(/^#/, '');
  return anchor === 'presentation' ? 'general' : findSection(anchor)?.id;
}
