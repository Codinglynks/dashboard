import { describe, expect, it } from 'vitest';
import { activeTab, mobileTabs, moreEntries, pageOf } from '../src/panel/mobile/navigation';

const ed = { edLinked: true, gmailEnabled: true, isAdmin: true };

describe('barre d’onglets mobile', () => {
  it('cinq onglets avec École Directe : Notes à la place de Mail', () => {
    const tabs = mobileTabs(ed);
    expect(tabs.map((t) => t.id)).toEqual(['dashboard', 'homeworks', 'agenda', 'grades', 'more']);
    expect(tabs.find((t) => t.id === 'grades')?.page).toBe('grades');
  });

  it('sans École Directe : Mail = Gmail ; sans Google non plus, pas d’onglet Mail', () => {
    const g = mobileTabs({ edLinked: false, gmailEnabled: true, isAdmin: false });
    expect(g.find((t) => t.id === 'mail')?.page).toBe('gmail');
    const none = mobileTabs({ edLinked: false, gmailEnabled: false, isAdmin: false });
    expect(none.map((t) => t.id)).toEqual(['dashboard', 'homeworks', 'agenda', 'more']);
  });

  it('« Plus » : Messagerie et Gmail (avec École Directe), Administration réservée aux admins', () => {
    expect(moreEntries(ed).map((e) => e.page)).toEqual([
      'messaging',
      'gmail',
      'admin',
      'settings',
      'account',
    ]);
    expect(
      moreEntries({ edLinked: false, gmailEnabled: true, isAdmin: false }).map((e) => e.page),
    ).toEqual(['settings', 'account']);
  });

  it('onglet actif : la page, sinon « Plus » pour les pages qui y figurent', () => {
    const tabs = mobileTabs(ed);
    expect(pageOf('/app/0/homeworks')).toBe('homeworks');
    expect(activeTab('/app/0/homeworks', tabs)).toBe('homeworks');
    expect(activeTab('/app/0/grades', tabs)).toBe('grades');
    expect(activeTab('/app/1/messaging/x', tabs)).toBe('more');
    expect(activeTab('/app/0/settings', tabs)).toBe('more');
    expect(activeTab('/app/0', tabs)).toBeNull();
  });
});

import { keyboardInset } from '../src/panel/mobile/keyboard';

describe('clavier virtuel', () => {
  it('hauteur masquée = viewport de mise en page − viewport visuel', () => {
    expect(keyboardInset(844, { height: 844, offsetTop: 0 })).toBe(0);
    expect(keyboardInset(844, { height: 520, offsetTop: 0 })).toBe(324);
    // iOS fait défiler le viewport visuel : le haut remonte d'autant.
    expect(keyboardInset(844, { height: 520, offsetTop: 100 })).toBe(224);
  });

  it('ignore les arrondis de la barre d’adresse', () => {
    expect(keyboardInset(844, { height: 843.4, offsetTop: 0 })).toBe(0);
  });
});
