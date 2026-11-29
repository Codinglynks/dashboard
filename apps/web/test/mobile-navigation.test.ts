import { describe, expect, it } from 'vitest';
import { activeTab, mobileTabs, moreEntries, pageOf } from '../src/panel/mobile/navigation';

const ed = { edLinked: true, googleEnabled: true, isAdmin: true };

describe('barre d’onglets mobile', () => {
  it('cinq onglets avec École Directe : Mail = Messagerie', () => {
    const tabs = mobileTabs(ed);
    expect(tabs.map((t) => t.id)).toEqual(['dashboard', 'homeworks', 'agenda', 'mail', 'more']);
    expect(tabs.find((t) => t.id === 'mail')?.page).toBe('messaging');
  });

  it('sans École Directe : Mail = Gmail ; sans Google non plus, pas d’onglet Mail', () => {
    const g = mobileTabs({ edLinked: false, googleEnabled: true, isAdmin: false });
    expect(g.find((t) => t.id === 'mail')?.page).toBe('gmail');
    const none = mobileTabs({ edLinked: false, googleEnabled: false, isAdmin: false });
    expect(none.map((t) => t.id)).toEqual(['dashboard', 'homeworks', 'agenda', 'more']);
  });

  it('« Plus » : Notes et Gmail (avec École Directe), Administration réservée aux admins', () => {
    expect(moreEntries(ed).map((e) => e.page)).toEqual([
      'grades',
      'gmail',
      'admin',
      'settings',
      'account',
    ]);
    expect(
      moreEntries({ edLinked: false, googleEnabled: true, isAdmin: false }).map((e) => e.page),
    ).toEqual(['settings', 'account']);
  });

  it('onglet actif : la page, sinon « Plus » pour les pages qui y figurent', () => {
    const tabs = mobileTabs(ed);
    expect(pageOf('/app/0/homeworks')).toBe('homeworks');
    expect(activeTab('/app/0/homeworks', tabs)).toBe('homeworks');
    expect(activeTab('/app/1/messaging/x', tabs)).toBe('mail');
    expect(activeTab('/app/0/grades', tabs)).toBe('more');
    expect(activeTab('/app/0/settings', tabs)).toBe('more');
    expect(activeTab('/app/0', tabs)).toBeNull();
  });
});
