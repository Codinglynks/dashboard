import { describe, expect, it } from 'vitest';
import { SETTINGS_SECTIONS, findSection, sectionFromHash } from '../src/panel/settings/sections';

describe('sous-pages des Paramètres', () => {
  it('chaque sous-page est retrouvée par son URL', () => {
    for (const section of SETTINGS_SECTIONS) expect(findSection(section.id)).toBe(section);
    expect(new Set(SETTINGS_SECTIONS.map((s) => s.id)).size).toBe(SETTINGS_SECTIONS.length);
  });

  it('URL absente ou inconnue : aucune sous-page', () => {
    expect(findSection(undefined)).toBeUndefined();
    expect(findSection('inconnu')).toBeUndefined();
  });

  it('les anciennes ancres ouvrent la bonne sous-page', () => {
    expect(sectionFromHash('#presentation')).toBe('general');
    expect(sectionFromHash('#connexions')).toBe('connexions');
    expect(sectionFromHash('#temps-libre')).toBe('temps-libre');
    expect(sectionFromHash('#securite')).toBe('securite');
    expect(sectionFromHash('')).toBeUndefined();
    expect(sectionFromHash('#inconnu')).toBeUndefined();
  });
});
