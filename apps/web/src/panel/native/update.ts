/** Mise à jour intégrée, telle que l'envoie l'application (UpdatePlugin.kt). Son écran est natif (UpdateScreen.kt). */

export interface UpdateCandidate {
  channel: 'release' | 'nightly';
  versionName: string;
  versionCode: number;
  size: number;
  notes: string;
  publishedAt: string;
}

export interface UpdateState {
  status: 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'confirming' | 'installing';
  /** Version installée. */
  installed: string;
  candidate?: UpdateCandidate;
}

/** La version installée contient-elle cette release ? Les notes d'une release ne s'affichent qu'une fois installée. */
export function includesRelease(installed: string, release: string): boolean {
  const parse = (version: string) => /^(\d+)\.(\d+)\.(\d+)(-)?/.exec(version);
  const current = parse(installed);
  const target = parse(release);
  if (!current || !target) return false;
  for (const i of [1, 2, 3]) {
    const difference = Number(current[i]) - Number(target[i]);
    if (difference !== 0) return difference > 0;
  }
  // 1.2.1-nightly.<commit> précède la release 1.2.1 ; 1.2.0+<commit> suit la 1.2.0.
  return !current[4] || Boolean(target[4]);
}

const PROMPT_KEY = 'panel-update-prompt';

const promptMark = ({ versionCode }: UpdateCandidate, now: Date) =>
  `${versionCode} ${now.toDateString()}`;

/** Version à proposer dans la pop-up : prête ou à télécharger, et pas déjà refusée aujourd'hui. */
export function candidateToPrompt(
  { status, candidate }: UpdateState,
  now: Date = new Date(),
): UpdateCandidate | null {
  if (!candidate || (status !== 'ready' && status !== 'available')) return null;
  try {
    if (localStorage.getItem(PROMPT_KEY) === promptMark(candidate, now)) return null;
  } catch {
    /* stockage indisponible : on propose quand même */
  }
  return candidate;
}

export function rememberPrompt(candidate: UpdateCandidate, now: Date = new Date()): void {
  try {
    localStorage.setItem(PROMPT_KEY, promptMark(candidate, now));
  } catch {
    /* stockage indisponible */
  }
}
