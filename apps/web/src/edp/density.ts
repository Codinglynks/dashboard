/**
 * Densité de l'interface : multiplie `--ui-density` (voir `panel/tokens.css`), donc la taille de tout ce qui est
 * en rem. Réglage propre à l'appareil, comme le thème d'EDP (la bonne densité dépend de l'écran).
 */
export const DENSITIES = ['compact', 'normal', 'large'] as const;
export type Density = (typeof DENSITIES)[number];

export const DENSITY_FACTOR: Record<Density, number> = { compact: 0.9, normal: 1, large: 1.12 };
export const DENSITY_LABEL: Record<Density, string> = {
  compact: 'Compact',
  normal: 'Normal',
  large: 'Large',
};

/** Valeur lue du stockage local → densité valide (`normal` pour toute valeur inattendue). */
export function toDensity(value: unknown): Density {
  return DENSITIES.find((d) => d === value) ?? 'normal';
}

export function densityFactor(value: unknown): number {
  return DENSITY_FACTOR[toDensity(value)];
}
