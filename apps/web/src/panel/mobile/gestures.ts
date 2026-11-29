/**
 * Logique pure des gestes tactiles (sans DOM, testée dans test/mobile-gestures.test.ts) :
 * verrouillage d'axe (conflit avec le défilement), tirer pour rafraîchir, glisser une carte, fermer une sheet.
 * `GestureLayer.tsx` branche ces règles sur les évènements tactiles.
 */

/** Distance (px) avant de décider si le doigt défile ou fait un geste : en dessous, rien ne se passe. */
export const SLOP = 10;
/** Un geste horizontal doit être nettement plus horizontal que vertical, sinon le défilement l'emporte. */
export const HORIZONTAL_BIAS = 1.5;

export type Axis = 'x' | 'y';

/**
 * Axe du geste, ou `null` tant que le doigt n'a pas dépassé `SLOP`. Le vertical (défilement) est prioritaire :
 * `x` seulement si |dx| > 1,5 × |dy|.
 */
export function lockAxis(dx: number, dy: number, slop = SLOP): Axis | null {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < slop) return null;
  return Math.abs(dx) > HORIZONTAL_BIAS * Math.abs(dy) ? 'x' : 'y';
}

/** Un geste « vers le bas depuis le haut » n'a de sens que si rien ne peut encore défiler vers le haut. */
export function atTop(scrollTops: number[]): boolean {
  return scrollTops.every((t) => t <= 0);
}

// --- Tirer pour rafraîchir ---------------------------------------------------------------------

export const PULL_THRESHOLD = 72;
export const PULL_MAX = 120;

/** Distance affichée pour un déplacement du doigt : résistance croissante, plafonnée à `PULL_MAX`. */
export function pullDistance(dy: number): number {
  if (dy <= 0) return 0;
  return PULL_MAX * (1 - Math.exp(-dy / (PULL_MAX * 1.2)));
}

export type PullPhase = 'idle' | 'pull' | 'armed';

export function pullPhase(distance: number): PullPhase {
  if (distance <= 0) return 'idle';
  return distance >= PULL_THRESHOLD * 0.85 ? 'armed' : 'pull';
}

/** Progression 0..1 vers le seuil, pour l'indicateur. */
export function pullProgress(distance: number): number {
  return Math.min(1, Math.max(0, distance / (PULL_THRESHOLD * 0.85)));
}

// --- Glisser une carte (marquer fait) ---------------------------------------------------------

export const SWIPE_MIN = 96;
export const SWIPE_FRACTION = 0.4;
export const FLICK_SPEED = 0.6; // px/ms

/** Déplacement affiché : seulement vers la droite, avec résistance au-delà du seuil. */
export function swipeOffset(dx: number, width: number): number {
  if (dx <= 0) return 0;
  const limit = swipeThreshold(width);
  return dx <= limit ? dx : limit + (dx - limit) * 0.25;
}

export function swipeThreshold(width: number): number {
  return Math.max(SWIPE_MIN, width * SWIPE_FRACTION);
}

/** Valide le geste : assez loin, ou un geste vif et assez long. */
export function swipeCommits(dx: number, width: number, velocity: number): boolean {
  if (dx >= swipeThreshold(width)) return true;
  return velocity >= FLICK_SPEED && dx >= SWIPE_MIN / 2;
}

// --- Fermer une bottom sheet -------------------------------------------------------------------

export const SHEET_CLOSE_DISTANCE = 120;

export function sheetCommits(dy: number, velocity: number): boolean {
  if (dy >= SHEET_CLOSE_DISTANCE) return true;
  return velocity >= FLICK_SPEED && dy >= 40;
}

// --- Suivi d'un doigt ----------------------------------------------------------------------------

export interface Sample {
  dx: number;
  dy: number;
  /** Vitesse sur les derniers ~100 ms (px/ms). */
  vx: number;
  vy: number;
  axis: Axis | null;
}

/**
 * Suit un doigt : déplacement depuis le départ, axe verrouillé une fois `SLOP` dépassé (puis figé : un geste qui
 * a commencé à défiler ne devient jamais un glissement de carte), vitesse sur une fenêtre glissante.
 */
export class DragTracker {
  private x0 = 0;
  private y0 = 0;
  private points: { x: number; y: number; t: number }[] = [];
  private _axis: Axis | null = null;
  private active = false;

  constructor(private readonly slop = SLOP) {}

  get tracking(): boolean {
    return this.active;
  }

  get axis(): Axis | null {
    return this._axis;
  }

  start(x: number, y: number, t: number): void {
    this.x0 = x;
    this.y0 = y;
    this.points = [{ x, y, t }];
    this._axis = null;
    this.active = true;
  }

  move(x: number, y: number, t: number): Sample | null {
    if (!this.active) return null;
    this.points.push({ x, y, t });
    while (this.points.length > 2 && t - this.points[0]!.t > 100) this.points.shift();
    const dx = x - this.x0;
    const dy = y - this.y0;
    if (this._axis === null) this._axis = lockAxis(dx, dy, this.slop);
    return { dx, dy, ...this.velocity(), axis: this._axis };
  }

  /** Fin du geste : dernier échantillon, puis le suivi s'arrête. */
  end(): Sample | null {
    if (!this.active) return null;
    const last = this.points[this.points.length - 1]!;
    const sample: Sample = {
      dx: last.x - this.x0,
      dy: last.y - this.y0,
      ...this.velocity(),
      axis: this._axis,
    };
    this.active = false;
    return sample;
  }

  /** Annulation (second doigt, touchcancel, geste abandonné) : rien n'est validé. */
  cancel(): void {
    this.active = false;
    this._axis = null;
    this.points = [];
  }

  private velocity(): { vx: number; vy: number } {
    const a = this.points[0]!;
    const b = this.points[this.points.length - 1]!;
    const dt = b.t - a.t;
    return dt > 0 ? { vx: (b.x - a.x) / dt, vy: (b.y - a.y) / dt } : { vx: 0, vy: 0 };
  }
}
