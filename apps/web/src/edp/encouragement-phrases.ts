/**
 * Phrases d'encouragement affichées dans les Notes et le Cahier de textes : choisies par des règles, sans
 * réseau, dans le ton des phrases d'EDP (`UpcomingAssignments`). La même phrase reste affichée toute la
 * journée pour un même élément.
 */
import { fnv1a } from '../vendor/edp/utils/utils';

/** Note triée par EDP (`gradesStore.js`), réduite à ce qui sert au choix de la phrase. */
export interface EdpGrade {
  id: string;
  /** Texte pour une absence, une dispense, une compétence… */
  value: number | string;
  scale: number;
  badges: string[];
  /** Faux pour une note simulée. */
  isReal: boolean;
}

export const GRADE_PHRASES = {
  star: [
    'Note maximale, rien à ajouter !',
    'Le sans-faute, tout simplement.',
    'Tous les points y sont. Bravo !',
    'Difficile de faire mieux que le maximum.',
    'Un devoir parfait, savourez !',
    'Rien à corriger, tout est là.',
  ],
  bestStudent: [
    'Personne n’a fait mieux dans la classe.',
    'La meilleure note de la classe, c’est la vôtre !',
    'Tout en haut du classement. Bravo !',
    'La note Max, c’est vous.',
    'La classe a trouvé sa meilleure note.',
  ],
  stonks: [
    'Votre moyenne dans cette matière vous dit merci.',
    'Mieux que votre moyenne habituelle, continuez !',
    'Ça monte ! Gardez le rythme.',
    'Un cran au-dessus de vos notes précédentes.',
    'La courbe part dans le bon sens.',
    'Le travail finit toujours par se voir.',
  ],
  greatStudent: [
    'Au-dessus de la moyenne de la classe, bien joué !',
    'Vous faites mieux que la moyenne de la classe.',
    'La moyenne de la classe est derrière vous.',
    'Du bon côté de la moyenne.',
    'Une longueur d’avance sur la moyenne de la classe.',
  ],
  keepOnFire: [
    'De quoi attiser le feu de la Streak.',
    'Un bon départ, à confirmer sur la prochaine note.',
    'Une bûche de plus dans le feu de la Streak.',
    'La Streak apprécie.',
  ],
  meh: [
    'Pile sur votre moyenne : la régularité, ça compte.',
    'Fidèle à votre moyenne, au centième près.',
    'Ni plus, ni moins : vous tenez le cap.',
    'Constance parfaite dans cette matière.',
  ],
  correct: [
    'La moyenne est là, la suite peut monter.',
    'Une base solide pour la prochaine note.',
    'C’est acquis. Reste à viser un peu plus haut.',
    'Quelques points à aller chercher la prochaine fois.',
    'Un coup d’œil à la correction, et ça repart.',
  ],
  low: [
    'Une note ne résume pas une année.',
    'Ça arrive à tout le monde. La prochaine sera l’occasion de remonter.',
    'Reprendre la correction à tête reposée aide souvent.',
    'Un devoir plus difficile que les autres, rien d’irrattrapable.',
    'Le plus utile maintenant : comprendre ce qui a coincé.',
    'Une question à votre professeur peut tout débloquer.',
    'Il y aura d’autres notes pour vous rattraper.',
  ],
} as const;

export const STREAK_PHRASES = {
  empty: [
    'La Streak attend votre première note.',
    'Pas encore de note : tout est possible.',
    'Le feu n’attend qu’une première note.',
  ],
  zero: [
    'Une bonne note suffit pour allumer le feu.',
    'Tout commence par une première étincelle.',
    'La prochaine note peut lancer la Streak.',
    'Le bois est prêt, il manque l’étincelle.',
  ],
  lost: [
    'La flamme s’est éteinte, la prochaine note peut la rallumer.',
    'Vous avez déjà su l’allumer, vous saurez recommencer.',
    'On souffle sur les braises et c’est reparti.',
    'Remise à zéro. Le record, lui, reste.',
    'Une nouvelle Streak commence toujours à zéro.',
  ],
  start: [
    'Les premières étincelles sont là.',
    'Le feu prend doucement.',
    'C’est lancé, à la prochaine note !',
    'Un bon début, ne laissez pas refroidir.',
    'La flamme est petite, mais elle est là.',
  ],
  growing: [
    'Ça commence à chauffer !',
    'La flamme grandit, continuez comme ça.',
    'Votre moyenne prend de la hauteur.',
    'Le feu a bien pris.',
    'Belle série, gardez le rythme !',
  ],
  hot: [
    'Attention, c’est brûlant !',
    'Le feu ne faiblit pas.',
    'Rien ne semble arrêter cette série.',
    'La chaleur se sent d’ici.',
    'Quelle série ! Votre moyenne en profite.',
  ],
  blazing: [
    'C’est un véritable brasier !',
    'À ce niveau-là, on ne compte plus.',
    'Un incendie que personne ne veut éteindre.',
    'Votre moyenne n’a plus froid depuis longtemps.',
    'Impressionnant. Tout simplement.',
  ],
  record: [
    'C’est votre record, et il peut encore grimper !',
    'Votre Streak n’est jamais montée aussi haut sur cette période.',
    'Au sommet de votre série. La suite s’écrit maintenant.',
    'Chaque nouvelle note peut battre le record.',
    'Record en cours, on ne lâche rien !',
  ],
  over: [
    'Période terminée, une nouvelle Streak commence à la prochaine.',
    'Page tournée : la prochaine période repart de zéro.',
    'Cette période est finie, place à la suivante.',
  ],
} as const;

export const DAY_PHRASES = {
  exam: [
    'Tout est prêt pour l’évaluation. Bon courage !',
    'Révisions terminées, il n’y a plus qu’à se faire confiance.',
    'Tout est coché, évaluation comprise. Reposez-vous bien.',
    'Le plus dur est fait. Bonne chance pour l’évaluation !',
  ],
  today: [
    'Tout est fait pour aujourd’hui, bien joué !',
    'Rien ne manque pour aujourd’hui.',
    'La journée est bouclée côté devoirs.',
    'Aujourd’hui, vous êtes à jour.',
  ],
  tomorrow: [
    'Tout est fait pour demain, profitez de votre soirée !',
    'Demain est prêt. Vous pouvez souffler.',
    'Plus rien à faire pour demain.',
    'Le sac est presque prêt, les devoirs aussi.',
    'Demain peut arriver tranquillement.',
  ],
  later: [
    'Tout est fait, et en avance !',
    'Une journée de moins à préparer.',
    'C’est fait, vous pouvez passer à autre chose.',
    'Vous avez pris de l’avance, profitez-en.',
    'Tout est coché. Bien joué !',
    'Un jour bouclé, l’esprit tranquille.',
  ],
} as const;

type GradeMood = keyof typeof GRADE_PHRASES;
type StreakMood = keyof typeof STREAK_PHRASES;
type DayMood = keyof typeof DAY_PHRASES;

/** Badges d'EDP, du plus au moins remarquable. */
const BADGES = ['star', 'bestStudent', 'stonks', 'greatStudent', 'keepOnFire', 'meh'] as const;

export function pickPhrase(phrases: readonly string[], key: string, today: string): string {
  return phrases[fnv1a(`${key}:${today}`) % phrases.length]!;
}

/** `null` : note simulée ou sans valeur chiffrée (absence, dispense, compétence…). */
export function gradeMood(grade: EdpGrade): GradeMood | null {
  if (!grade.isReal || typeof grade.value !== 'number' || !(grade.scale > 0)) return null;
  const badge = BADGES.find((b) => grade.badges.includes(b));
  if (badge) return badge;
  return grade.value / grade.scale >= 0.5 ? 'correct' : 'low';
}

export function streakMood(
  streak: number,
  record: number,
  { hasGrades, isOver }: { hasGrades: boolean; isOver: boolean },
): StreakMood {
  if (isOver) return 'over';
  if (!hasGrades) return 'empty';
  if (streak <= 0) return record > 0 ? 'lost' : 'zero';
  if (streak < 3) return 'start';
  if (streak >= record) return 'record';
  if (streak < 6) return 'growing';
  return streak < 10 ? 'hot' : 'blazing';
}

/** Jour `AAAA-MM-JJ` dont tous les devoirs sont faits. `null` : jour passé. */
export function dayMood(
  tasks: { isInterrogation?: boolean }[],
  day: string,
  today: string,
): DayMood | null {
  if (day < today) return null;
  if (tasks.some((t) => t.isInterrogation)) return 'exam';
  if (day === today) return 'today';
  const tomorrow = new Date(`${today}T00:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  return day === tomorrow.toISOString().slice(0, 10) ? 'tomorrow' : 'later';
}
