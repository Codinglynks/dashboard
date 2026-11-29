import { describe, expect, it } from 'vitest';
import {
  DragTracker,
  PULL_THRESHOLD,
  SHEET_CLOSE_DISTANCE,
  SLOP,
  atTop,
  lockAxis,
  pullDistance,
  pullPhase,
  sheetCommits,
  swipeCommits,
  swipeOffset,
  swipeThreshold,
} from '../src/panel/mobile/gestures';

describe('verrouillage d’axe (conflit avec le défilement)', () => {
  it('rien avant le seuil de 10 px', () => {
    expect(lockAxis(SLOP - 1, 0)).toBeNull();
    expect(lockAxis(0, -(SLOP - 1))).toBeNull();
  });

  it('le vertical l’emporte : un geste en diagonale reste un défilement', () => {
    expect(lockAxis(14, 12)).toBe('y');
    expect(lockAxis(20, 16)).toBe('y');
    expect(lockAxis(30, 20)).toBe('y'); // exactement 1,5 × : pas strictement supérieur
    expect(lockAxis(31, 20)).toBe('x');
    expect(lockAxis(0, 40)).toBe('y');
  });

  it('seul un geste nettement horizontal est horizontal', () => {
    expect(lockAxis(40, 5)).toBe('x');
    expect(lockAxis(-40, 5)).toBe('x');
  });

  it('un geste ne démarre qu’en haut de tous les conteneurs défilants', () => {
    expect(atTop([])).toBe(true);
    expect(atTop([0, 0])).toBe(true);
    expect(atTop([0, 12])).toBe(false);
  });
});

describe('DragTracker', () => {
  it('l’axe est figé après verrouillage : défiler puis dériver à droite ne devient pas un glissement', () => {
    const t = new DragTracker();
    t.start(100, 400, 0);
    expect(t.move(102, 420, 16)?.axis).toBe('y');
    expect(t.move(180, 430, 32)?.axis).toBe('y');
  });

  it('calcule le déplacement et la vitesse', () => {
    const t = new DragTracker();
    t.start(0, 0, 0);
    t.move(60, 0, 50);
    const s = t.end()!;
    expect(s.dx).toBe(60);
    expect(s.axis).toBe('x');
    expect(s.vx).toBeCloseTo(1.2);
    expect(t.tracking).toBe(false);
  });

  it('annulation : plus de suivi, rien à valider', () => {
    const t = new DragTracker();
    t.start(0, 0, 0);
    t.move(80, 0, 40);
    t.cancel();
    expect(t.tracking).toBe(false);
    expect(t.move(120, 0, 60)).toBeNull();
    expect(t.end()).toBeNull();
  });

  it('un nouveau départ remet l’axe à zéro', () => {
    const t = new DragTracker();
    t.start(0, 0, 0);
    t.move(0, 30, 20);
    t.start(0, 0, 100);
    expect(t.axis).toBeNull();
  });
});

describe('tirer pour rafraîchir', () => {
  it('distance nulle vers le haut, croissante avec résistance, plafonnée', () => {
    expect(pullDistance(-20)).toBe(0);
    expect(pullDistance(50)).toBeLessThan(50);
    expect(pullDistance(100)).toBeGreaterThan(pullDistance(50));
    expect(pullDistance(10_000)).toBeLessThanOrEqual(120);
  });

  it('phases : repos, tirer, armé au seuil', () => {
    expect(pullPhase(0)).toBe('idle');
    expect(pullPhase(10)).toBe('pull');
    expect(pullPhase(PULL_THRESHOLD)).toBe('armed');
  });
});

describe('glisser une carte', () => {
  const width = 360;

  it('seuil : 40 % de la largeur, au moins 96 px', () => {
    expect(swipeThreshold(360)).toBe(144);
    expect(swipeThreshold(200)).toBe(96);
  });

  it('seulement vers la droite, avec résistance au-delà du seuil', () => {
    expect(swipeOffset(-50, width)).toBe(0);
    expect(swipeOffset(100, width)).toBe(100);
    expect(swipeOffset(244, width)).toBeLessThan(244);
  });

  it('valide au seuil, ou sur un geste vif assez long ; sinon annule', () => {
    expect(swipeCommits(150, width, 0.1)).toBe(true);
    expect(swipeCommits(100, width, 0.1)).toBe(false);
    expect(swipeCommits(60, width, 0.9)).toBe(true);
    expect(swipeCommits(30, width, 0.9)).toBe(false);
  });
});

describe('fermer une bottom sheet', () => {
  it('distance ou vitesse', () => {
    expect(sheetCommits(SHEET_CLOSE_DISTANCE, 0)).toBe(true);
    expect(sheetCommits(60, 0.1)).toBe(false);
    expect(sheetCommits(60, 0.8)).toBe(true);
    expect(sheetCommits(10, 2)).toBe(false);
  });
});
