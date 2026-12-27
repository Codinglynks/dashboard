/** État de la mise à jour intégrée, tel que l'envoie l'application (UpdatePlugin.kt), et textes de son écran. */

export interface UpdateCandidate {
  channel: 'release' | 'nightly';
  versionName: string;
  versionCode: number;
  size: number;
  notes: string;
  publishedAt: string;
}

export type UpdateFailure =
  'network' | 'storage' | 'corrupt' | 'rejected' | 'cancelled' | 'install';

export interface UpdateState {
  status: 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'confirming' | 'installing';
  /** Version installée. */
  installed: string;
  nightly: boolean;
  /** Nightly installée, option désactivée : l'application attend une release plus récente. */
  waitsForRelease: boolean;
  candidate?: UpdateCandidate;
  downloaded: number;
  failure?: UpdateFailure;
  /** Dernière vérification réussie, en millisecondes ; 0 : aucune. */
  lastCheck: number;
  /** « Installer des applis inconnues » autorisé pour Panel. */
  canInstall: boolean;
  notifications: 'granted' | 'prompt' | 'denied';
}

export const UPDATE_SECTION = 'mise-a-jour';

export const isBusy = ({ status }: UpdateState) =>
  status === 'checking' || status === 'downloading' || status === 'installing';

const FAILURES: Record<UpdateFailure, string> = {
  network: 'Impossible de joindre Panel. Vérifiez votre connexion, puis réessayez.',
  storage: 'L’espace de stockage est insuffisant. Libérez de la place, puis réessayez.',
  corrupt: 'Le fichier téléchargé est incomplet ou abîmé. Il a été supprimé.',
  rejected: 'Le fichier téléchargé n’est pas une version valide de Panel. Il a été supprimé.',
  cancelled: 'Installation annulée. Le fichier téléchargé a été supprimé.',
  install: 'Android a refusé l’installation. Le fichier téléchargé a été supprimé.',
};

export const failureText = (failure: UpdateFailure | undefined): string | null =>
  failure ? (FAILURES[failure] ?? 'La mise à jour a échoué.') : null;

const megabytes = (bytes: number) =>
  (bytes / 1_000_000).toLocaleString('fr-FR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });

export const sizeText = (bytes: number): string => `${megabytes(bytes)} Mo`;

export const progressText = (downloaded: number, size: number): string =>
  `${megabytes(Math.min(downloaded, size))} sur ${sizeText(size)}`;

export function lastCheckText(lastCheck: number, now: Date = new Date()): string {
  if (!lastCheck) return 'Aucune vérification pour le moment';
  const date = new Date(lastCheck);
  const time = date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const day =
    date.toDateString() === now.toDateString()
      ? 'aujourd’hui'
      : `le ${date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}`;
  return `Dernière vérification ${day} à ${time}`;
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
