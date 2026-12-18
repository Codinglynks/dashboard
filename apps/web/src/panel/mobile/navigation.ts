/**
 * Logique pure de la barre d'onglets du bas (mobile) : quels onglets, lequel est actif, et le contenu de la
 * feuille « Plus ». Sans React, pour être testée seule (test/mobile-navigation.test.ts).
 */
export type TabId = 'dashboard' | 'homeworks' | 'agenda' | 'grades' | 'mail' | 'more';

export interface TabSpec {
  id: TabId;
  title: string;
  /** Libellé court sous l'icône. */
  label: string;
  /** Page (segment après `/app/:userId/`) ; absent pour « Plus ». */
  page?: string;
}

export interface MobileNavContext {
  edLinked: boolean;
  gmailEnabled: boolean;
  isAdmin: boolean;
}

export interface MoreEntry {
  page: string;
  title: string;
  icon: 'grades' | 'messaging' | 'gmail' | 'admin' | 'settings' | 'account';
}

/** Onglets : Accueil, Cahier de textes, Agenda, Notes (avec École Directe) ou Mail (Gmail sinon), Plus. */
export function mobileTabs(ctx: MobileNavContext): TabSpec[] {
  const tabs: TabSpec[] = [
    { id: 'dashboard', title: 'Accueil', label: 'Accueil', page: 'dashboard' },
    { id: 'homeworks', title: 'Cahier de texte', label: 'Cahier', page: 'homeworks' },
    { id: 'agenda', title: 'Agenda', label: 'Agenda', page: 'agenda' },
  ];
  if (ctx.edLinked) tabs.push({ id: 'grades', title: 'Notes', label: 'Notes', page: 'grades' });
  else if (ctx.gmailEnabled)
    tabs.push({ id: 'mail', title: 'Gmail', label: 'Mail', page: 'gmail' });
  tabs.push({ id: 'more', title: 'Plus', label: 'Plus' });
  return tabs;
}

/** Entrées de la feuille « Plus » : tout ce qui n'a pas d'onglet. */
export function moreEntries(ctx: MobileNavContext): MoreEntry[] {
  const entries: MoreEntry[] = [];
  // Avec École Directe, l'onglet Notes remplace Mail : Messagerie et Gmail passent dans « Plus ».
  if (ctx.edLinked) entries.push({ page: 'messaging', title: 'Messagerie', icon: 'messaging' });
  if (ctx.edLinked && ctx.gmailEnabled)
    entries.push({ page: 'gmail', title: 'Gmail', icon: 'gmail' });
  if (ctx.isAdmin) entries.push({ page: 'admin', title: 'Administration', icon: 'admin' });
  entries.push({ page: 'settings', title: 'Paramètres', icon: 'settings' });
  entries.push({ page: 'account', title: 'Compte', icon: 'account' });
  return entries;
}

/** Page courante d'après le chemin `/app/:userId/<page>/…`. */
export function pageOf(pathname: string): string {
  return pathname.split('/')[3] ?? '';
}

/** Onglet actif : l'onglet de la page, sinon « Plus » quand la page y figure (Notes, Paramètres…). */
export function activeTab(pathname: string, tabs: TabSpec[]): TabId | null {
  const page = pageOf(pathname);
  const direct = tabs.find((t) => t.page === page);
  if (direct) return direct.id;
  return tabs.some((t) => t.id === 'more') && page ? 'more' : null;
}
