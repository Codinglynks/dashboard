/**
 * Fournisseur du contexte `AppContext` attendu par les composants d'Ecole Directe Plus (EDP, MIT).
 *
 * Remplace l'état global de src/App.jsx d'EDP : magasin `userData`, réglages d'affichage, thème, fonctions
 * de chargement. Les données viennent exclusivement de notre API (src/edp/data.ts) ; aucun identifiant ni
 * jeton École Directe n'est stocké dans le navigateur. Seules les préférences d'interface sont gardées
 * en localStorage (lectures et écritures protégées par try/catch).
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import type { Context, ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { addDays, PRONOTE_HOMEWORK_DAYS } from '@panel/shared';
import type {
  EdSendMessageInput,
  RevisionPlan,
  RevisionRemoval,
  RevisionResult,
  Task,
} from '@panel/shared';
import { errorMessage, isOfflineError } from '../api';
import { syncNativeTheme } from '../panel/native/theme';
import { getOfflineState, subscribeOffline } from '../panel/offline/status';
import { followExams } from '../panel/revision/exam-changes';
import type { ExamChange, UpcomingHomework } from '../panel/revision/exam-changes';
import { todayStr } from '../format';
import { AppContext as EdpAppContext } from '../vendor/edp/App';
import { createGradesStore } from '../vendor/edp/gradesStore';
import {
  createSorters,
  enrichTimetableWithHomework,
  hasDetailedHomeworkDay,
  storedCourseworkForCourse,
} from '../vendor/edp/sorters';
import { getCurrentSchoolYear } from '../vendor/edp/utils/date';
import { normalizeLiveGrades, periodsOf, toEdRawWithPeriods } from './adapter';
import type { EdPeriodInfo } from './adapter';
import {
  edData,
  edDownload,
  isReauthError,
  localIsoDate,
  schoolSource,
  sendHomeworkDone,
} from './data';
import { flushOutbox } from './outbox';
import type { EdMessageFolderType, EdpAccount, Raw } from './data';
import type { EdpGrade } from './encouragement-phrases';
import { taskData } from './tasks';
import {
  findTaskByNumericId,
  mergeTasksIntoHomeworks,
  remapUpcomingAssignments,
  routeDone,
  stripPanelItems,
} from './tasks-adapter';
import type {
  EdpHomeworkItem,
  EdpHomeworks,
  EdpUpcomingAssignment,
  PanelTaskItem,
} from './tasks-adapter';

import { DENSITIES, densityFactor } from './density';

// --- Réglages -------------------------------------------------------------------------------------

/** Réglages d'EDP repris (valeurs par défaut de `defaultSettings` d'EDP, sans ceux liés au login direct). */
export const SETTING_DEFAULTS = {
  displayTheme: 'auto',
  displayMode: 'quality',
  displayDensity: 'normal',
  touchGestures: true,
  isSepiaEnabled: false,
  isHighContrastEnabled: false,
  isGrayscaleEnabled: false,
  isPhotoBlurEnabled: false,
  isPartyModeEnabled: true,
  isPeriodEventEnabled: true,
  isStreamerModeEnabled: false,
  gradeScale: 20,
  isGradeScaleEnabled: false,
  schoolYear: getCurrentSchoolYear(),
  isSchoolYearEnabled: false,
  lucioleFont: false,
  windowArrangement: [],
  allowWindowsArrangement: true,
  dynamicLoading: true,
  negativeBadges: false,
  selectedChart: 0,
} as Record<string, unknown>;

const SETTING_META: Record<string, { values?: unknown[]; min?: number; max?: number }> = {
  displayTheme: { values: ['light', 'auto', 'dark'] },
  displayMode: { values: ['quality', 'balanced', 'performance'] },
  displayDensity: { values: [...DENSITIES] },
  selectedChart: { values: [0, 1, 2] },
  gradeScale: { min: 1, max: 100 },
};

const SETTINGS_KEY = 'panel:edp:settings';

export function readStoredSettings(): Record<string, unknown> {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    const out: Record<string, unknown> = { ...SETTING_DEFAULTS };
    for (const key of Object.keys(SETTING_DEFAULTS)) {
      if (parsed[key] !== undefined) out[key] = parsed[key];
    }
    return out;
  } catch {
    return { ...SETTING_DEFAULTS };
  }
}

function writeStoredSettings(settings: Record<string, unknown>): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* stockage indisponible (navigation privée…) : réglages gardés pour la session */
  }
}

// --- Mise en page -----------------------------------------------------------------------------------

const BREAKPOINT_MOBILE = 450; // px, WINDOW_WIDTH_BREAKPOINT_MOBILE_LAYOUT d'EDP
const BREAKPOINT_TABLET = 869; // px, WINDOW_WIDTH_BREAKPOINT_TABLET_LAYOUT d'EDP

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia?.(query).matches ?? false);
  useEffect(() => {
    const mql = window.matchMedia?.(query);
    if (!mql) return;
    const onChange = () => setMatches(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

const prefersDark = () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true;

/** Thème réellement affiché (comme getActualDisplayTheme d'EDP). */
export function actualTheme(displayTheme: unknown): 'light' | 'dark' {
  if (displayTheme === 'light' || displayTheme === 'dark') return displayTheme;
  return prefersDark() ? 'dark' : 'light';
}

/** Applique thème, mode d'affichage et filtres sur <html> (effets de App.jsx et Root.jsx d'EDP). */
export function applyDocumentSettings(settings: Record<string, unknown>, animate = false): void {
  const root = document.documentElement;
  const theme = actualTheme(settings.displayTheme);
  root.classList.toggle('dark', theme === 'dark');
  root.classList.toggle('light', theme === 'light');
  const meta = document.getElementById('theme-color');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#181829' : '#e4e4ff');
  syncNativeTheme(settings.displayTheme);
  for (const mode of ['quality', 'balanced', 'performance']) root.classList.remove(mode);
  root.classList.add(String(settings.displayMode ?? 'quality'));
  let filters = '';
  if (settings.isSepiaEnabled) filters += 'sepia(.5) ';
  if (settings.isHighContrastEnabled) filters += 'contrast(1.5) ';
  if (settings.isGrayscaleEnabled) filters += 'grayscale(1) ';
  root.style.filter = filters;
  root.style.setProperty('--font-family', settings.lucioleFont ? 'Luciole, sans-serif' : '');
  // Densité : multiplie `--ui-density` (tokens.css). Normal retire la propriété, la valeur du CSS (1) s'applique.
  const density = densityFactor(settings.displayDensity);
  root.style.setProperty('--ui-density', density === 1 ? '' : String(density));
  if (animate && settings.displayMode === 'quality') {
    root.classList.add('switching-theme');
    window.setTimeout(() => root.classList.remove('switching-theme'), 500);
  }
}

// --- Emploi du temps ----------------------------------------------------------------------------------

/** `enrichTimetableWithHomework` d'EDP, sur les seuls devoirs École Directe : une tâche du panel ne marque pas un cours. */
function enrichTimetableWithEdHomework(courses: Raw[], homeworks: EdpHomeworks | undefined): Raw[] {
  return enrichTimetableWithHomework(
    courses,
    homeworks && stripPanelItems(homeworks, homeworks),
  ) as Raw[];
}

// --- Fichiers ----------------------------------------------------------------------------------------

/**
 * Fichier téléchargeable, même interface que la classe `File` de App.jsx d'EDP (fetch, download,
 * install), mais servi par notre backend en streaming.
 */
export class EdpFile {
  id: string | number;
  type: string;
  name: string;
  extension: string;
  specialParams: Record<string, unknown>;
  state: 'inactive' | 'fetching' | 'requestForInstall' | 'error' = 'inactive';
  blob?: Blob;

  constructor(
    id: string | number,
    type: string,
    file: string,
    name: string = file.slice(0, file.lastIndexOf('.')),
    specialParams: Record<string, unknown> = {},
  ) {
    this.id = id;
    this.type = type;
    this.name = name || file;
    this.extension = file.includes('.') ? file.slice(file.lastIndexOf('.') + 1) : '';
    this.specialParams = specialParams;
  }

  get fileName(): string {
    return this.extension ? `${this.name}.${this.extension}` : this.name;
  }

  fetch(): void {
    if (this.blob) return;
    if (this.state !== 'requestForInstall') this.state = 'fetching';
    edDownload(this.type, this.id, {
      idDevoir: this.specialParams.idDevoir as number | undefined,
      name: this.fileName,
    })
      .then((blob) => {
        this.blob = blob;
        if (this.state === 'requestForInstall') this.install();
        this.state = 'inactive';
      })
      .catch(() => {
        this.state = 'error';
      });
  }

  download(): void {
    if (this.blob) this.install();
    else if (this.state === 'fetching') this.state = 'requestForInstall';
    else {
      this.state = 'requestForInstall';
      this.fetch();
    }
  }

  install(): void {
    if (!this.blob) return;
    const url = URL.createObjectURL(this.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = this.fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
}

// --- Contexte ----------------------------------------------------------------------------------------

type Setter = (value: unknown) => void;

export interface EdpContextValue {
  useUserData: (key?: string) => {
    get: (key?: string) => unknown;
    set: (keyOrValue: unknown, value?: unknown) => void;
  };
  useUserSettings: (setting?: string) => {
    get: (name?: string) => unknown;
    set: (nameOrValue: unknown, value?: unknown) => void;
    object: (name?: string) => Record<string, unknown>;
  };
  refreshApp: () => void;
  sortGrades: (grades: unknown, activeAccount: number) => void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  addNewGrade: (draft: any) => void;
  deleteFakeGrade: (uuid: string, subjectKey: string, periodKey: string) => void;
  toggleSubjectExcluded: (subjectKey: string, periodKey: string) => void;
  fetchUserGrades: (controller?: AbortController) => Promise<void>;
  fetchHomeworks: (controller?: AbortController, date?: Date | 'incoming') => Promise<void>;
  fetchHomeworksSequentially: (
    controller?: AbortController,
    date?: Date | 'incoming',
  ) => Promise<void>;
  fetchHomeworksDone: (tasks: { tasksDone?: number[]; tasksNotDone?: number[] }) => Promise<void>;
  fetchUserTimeline: (controller?: AbortController) => Promise<void>;
  enrichTimetableWithHomework: (courses: Raw[], homeworks: EdpHomeworks | undefined) => Raw[];
  fetchTimetable: (args: { startDate: Date; endDate: Date }) => Promise<Raw[]>;
  fetchTimetableCoursework: (args: { course: { start: Date } & Raw }) => Promise<unknown[]>;
  fetchMessages: (folderId?: number) => Promise<void>;
  fetchMessageContent: (id: number) => Promise<void>;
  fetchMessageMarkAsUnread: (ids: number[]) => Promise<void>;
  sendMessage: (message: EdSendMessageInput) => Promise<void>;
  renameFolder: (id: number, name: string) => Promise<void>;
  deleteFolder: (id: number) => Promise<boolean | undefined>;
  createFolder: (name: string) => Promise<number | undefined>;
  archiveMessage: (id: number) => Promise<boolean | undefined>;
  unarchiveMessage: (id: number) => Promise<boolean | undefined>;
  moveMessage: (ids: number[], folderId: number) => Promise<boolean | undefined>;
  deleteMessage: (id: number) => Promise<boolean | undefined>;
  fetchSchoolLife: () => Promise<void>;
  sortSchoolLife: (schoolLife: unknown, activeAccount: number) => void;
  fetchAdministrativeDocuments: (year: string) => Promise<void>;
  promptInstallPWA: () => void;
  grades: unknown[];
  timeline: unknown[];
  schoolLife: unknown[];
  activeAccount: number;
  setActiveAccount: (index: number) => void;
  accountsListState: EdpAccount[];
  isLoggedIn: boolean;
  setIsLoggedIn: (value: boolean) => void;
  isMobileLayout: boolean;
  isTabletLayout: boolean;
  isStandaloneApp: boolean;
  isDevChannel: boolean;
  isFullScreen: boolean;
  setIsFullScreen: (value: boolean) => void;
  globalSettings: Record<string, { value: unknown; set: Setter }>;
  actualDisplayTheme: 'light' | 'dark';
  currentEDPVersion: string;
  /** Erreur de chargement la plus récente (affichée par les pages du panel). */
  lastError: unknown;
  /** Panel : planification d'un devoir ou d'une tâche (bouton « Planifier » du cahier de texte). */
  planHomework: (homework: PlannableHomework) => void;
  canPlanHomework: boolean;
  // --- Panel : tâches dans le Cahier de textes (src/edp/tasks-adapter.ts) ---
  /** Tâches du panel (`/api/tasks`), `undefined` avant le premier chargement. */
  panelTasks: Task[] | undefined;
  /** Fuseau de l'utilisateur (réglages du panel). */
  timezone: string;
  /** Élève École Directe choisi (références `{élève}:{idDevoir}`). */
  studentId: number | null;
  reloadPanelTasks: () => Promise<void>;
  /** Tâche créée ou modifiée : remplace (ou ajoute) la tâche dans la liste. */
  applyPanelTask: (task: Task) => void;
  forgetPanelTask: (id: string) => void;
  /** Plans de révision enregistrés ; leurs séances sont des tâches (`planId`). */
  revisionPlans: RevisionPlan[];
  /** Contrôles déplacés ou annulés depuis l'enregistrement de leur plan, par plan. */
  examChanges: ReadonlyMap<string, ExamChange>;
  /** Garde le plan tel quel : ce changement n'est plus signalé. */
  keepRevision: (planId: string, change: ExamChange) => Promise<void>;
  /** Plan enregistré ou modifié, avec toutes ses séances. */
  applyRevision: (result: RevisionResult) => void;
  forgetRevision: (planId: string) => void;
  /** Séances supprimées dans Panel, mais encore dans Google Agenda. */
  revisionRemovals: RevisionRemoval[];
  setRevisionRemovals: (removals: RevisionRemoval[]) => void;
  /** Met les séances d'accord avec Google Agenda ; renvoie le message d'erreur éventuel. */
  syncRevisions: (force?: boolean) => Promise<string | null>;
  /** Ajoute un plan à Google Agenda, ou envoie ce qui manque ; renvoie le message d'erreur éventuel. */
  sendRevision: (planId: string) => Promise<string | null>;
  /** Fenêtre d'action en cours (éditeur, suppression, planification), affichée par `PanelTaskHost`. */
  taskAction: PanelTaskAction | null;
  openTaskAction: (action: PanelTaskAction | null) => void;
  /** Erreur d'une action sur une tâche (affichée par `PanelTaskHost`). */
  taskError: string | null;
  setTaskError: (message: string | null) => void;
  /** Pied de carte d'une tâche du panel (DetailedTask d'EDP) : Modifier, Supprimer, Planifier. */
  renderPanelTaskFooter?: (task: PanelTaskItem, day: string) => ReactNode;
  /** Bouton ajouté au pied de carte d'un devoir École Directe (tâche liée). */
  renderHomeworkFooterExtra?: (homework: EdpHomeworkItem, day: string) => ReactNode;
  /** Phrases d'encouragement (src/edp/encouragements.tsx) : note, streak et journée terminée. */
  renderGradeEncouragement?: EncouragementRenderers['grade'];
  renderStreakEncouragement?: EncouragementRenderers['streak'];
  renderDayEncouragement?: EncouragementRenderers['day'];
  /** Objectif de moyenne d'une matière, après l'œil de sa ligne (src/panel/grades/GradeGoals.tsx). */
  renderSubjectGoal?: SubjectGoalRenderer;
}

/** Devoir École Directe auquel rattacher une nouvelle tâche. */
export interface LinkedHomework {
  /** `{élève}:{idDevoir}` */
  ref: string;
  date: string;
  subject: string;
}

export type PanelTaskAction =
  | { kind: 'create'; linkedTo?: LinkedHomework; date?: string }
  | { kind: 'edit'; task: Task }
  | { kind: 'delete'; task: Task }
  | { kind: 'plan'; task: Task }
  | { kind: 'revision'; exam: LinkedHomework; alreadyPlanned?: boolean }
  | { kind: 'delete-revision'; plan: RevisionPlan }
  /** Google Agenda n'a pas tout reçu : ce qui manque, et « Réessayer ». */
  | { kind: 'revision-calendar'; exam: LinkedHomework; error: string | null };

/** Rendus fournis par le panel (src/edp/taskFooter.tsx) aux points d'extension de DetailedTask. */
export interface TaskRenderers {
  panelTaskFooter: (task: PanelTaskItem, day: string) => ReactNode;
  homeworkFooterExtra: (homework: EdpHomeworkItem, day: string) => ReactNode;
}

/** Rendus des phrases d'encouragement, fournis aux points d'extension de Grades et Notebook. */
export interface EncouragementRenderers {
  grade: (grade: EdpGrade) => ReactNode;
  streak: (streak: number, record: number) => ReactNode;
  day: (tasks: EdpHomeworkItem[], day: string) => ReactNode;
}

export type SubjectGoalRenderer = (subjectKey: string, periodKey: string) => ReactNode;

/** Devoir École Directe à planifier, tel que transmis par le composant DetailedTask d'EDP. */
export interface PlannableHomework {
  id: number | string;
  subject: string;
  day: string;
  isDone: boolean;
  isInterrogation?: boolean;
}

const EdpStoreContext = createContext<EdpContextValue | null>(null);
// Le contexte d'EDP est déclaré en JS (createContext(null)) : on le type ici avec la valeur fournie.
const AppContext = EdpAppContext as unknown as Context<EdpContextValue | null>;

export function useEdp(): EdpContextValue {
  const value = useContext(EdpStoreContext);
  if (!value) throw new Error('useEdp doit être utilisé sous <EdpProvider>');
  return value;
}

interface ProviderProps {
  children: ReactNode;
  accounts: EdpAccount[];
  activeAccount: number;
  onActiveAccountChange: (index: number) => void;
  /** Vrai quand École Directe est rattaché, avec un élève choisi et un jeton valide. */
  edReady: boolean;
  /** Appelé quand le backend signale un jeton École Directe expiré (409 reauth_required). */
  onReauthRequired: () => void;
  /** École Directe rattaché (même si le jeton a expiré). */
  edLinked?: boolean;
  /** Élève École Directe choisi. */
  studentId?: number | null;
  /** Google Calendar connecté : tâches et devoirs planifiables. */
  canPlan?: boolean;
  taskRenderers?: TaskRenderers;
  encouragementRenderers?: EncouragementRenderers;
  subjectGoalRenderer?: SubjectGoalRenderer;
}

export function EdpProvider({
  children,
  accounts,
  activeAccount,
  onActiveAccountChange,
  edReady,
  onReauthRequired,
  studentId = null,
  canPlan = false,
  taskRenderers,
  encouragementRenderers,
  subjectGoalRenderer,
}: ProviderProps) {
  // Données (sortedGrades, sortedHomeworks…) : lues en direct depuis la ref, rendu déclenché par `version`.
  const dataRef = useRef<Record<number, Record<string, unknown>>>({});
  const settingsRef = useRef<Record<string, unknown>>(readStoredSettings());
  const [version, bump] = useReducer((n: number) => n + 1, 0);
  const [grades, setGrades] = useState<unknown[]>([]);
  const [timeline, setTimeline] = useState<unknown[]>([]);
  const [schoolLife, setSchoolLife] = useState<unknown[]>([]);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [lastError, setLastError] = useState<unknown>(null);
  const [isLoggedIn, setIsLoggedIn] = useState(edReady);
  const accountRef = useRef(activeAccount);
  accountRef.current = activeAccount;

  // --- Panel : tâches fusionnées dans le Cahier de textes ---
  const [panelTasks, setPanelTasks] = useState<Task[] | undefined>(undefined);
  const [savedPlans, setRevisionPlans] = useState<RevisionPlan[]>([]);
  const [upcoming, setUpcoming] = useState<UpcomingHomework | null>(null);
  const [revisionRemovals, setRevisionRemovals] = useState<RevisionRemoval[]>([]);
  /** Une séance au moins concerne Google Agenda : sinon, il n'est jamais lu. */
  const inCalendarRef = useRef(false);
  inCalendarRef.current =
    revisionRemovals.length > 0 || Boolean(panelTasks?.some((t) => t.calendarState));
  const [timezone, setTimezone] = useState('Europe/Paris');
  const [taskAction, setTaskAction] = useState<PanelTaskAction | null>(null);
  const [taskError, setTaskError] = useState<string | null>(null);
  const panelTasksRef = useRef(panelTasks);
  panelTasksRef.current = panelTasks;
  const today = todayStr(timezone);
  const school = schoolSource();
  // Les devoirs d'un autre élève ou d'une autre école ne disent rien des contrôles de celui-ci.
  const { plans: revisionPlans, changes: examChanges } = useMemo(
    () =>
      followExams(
        savedPlans,
        upcoming?.studentId === studentId && upcoming?.school === school ? upcoming : null,
        today,
      ),
    [savedPlans, upcoming, studentId, school, today],
  );
  const mergeOpts = {
    tz: timezone,
    today,
    studentId,
    edExpected: isLoggedIn,
    school,
    examChanges,
  };
  const mergeOptsRef = useRef(mergeOpts);
  mergeOptsRef.current = mergeOpts;

  const reloadPanelTasks = useCallback(async () => {
    try {
      const list = await taskData.list();
      setPanelTasks(list.tasks);
      setRevisionPlans(list.revisionPlans);
      setRevisionRemovals(list.revisionRemovals);
    } catch (err) {
      console.error(err);
    }
  }, []);
  const syncRevisions = useCallback(
    async (force = false) => {
      if (!inCalendarRef.current) return null;
      try {
        const { changed, calendarError } = await taskData.syncRevisions(force);
        if (changed) await reloadPanelTasks();
        return calendarError;
      } catch (err) {
        return errorMessage(err);
      }
    },
    [reloadPanelTasks],
  );
  // Séances déplacées ou supprimées dans Google Agenda : lues une fois les tâches affichées.
  const tasksLoaded = panelTasks !== undefined;
  useEffect(() => {
    if (tasksLoaded) void syncRevisions();
  }, [tasksLoaded, syncRevisions]);
  useEffect(() => {
    void reloadPanelTasks();
    taskData
      .timezone()
      .then(setTimezone)
      .catch(() => undefined);
  }, [reloadPanelTasks]);

  // Devoirs et tâches cochés hors ligne : envoyés au chargement puis à chaque retour de la connexion.
  useEffect(() => {
    const flush = () =>
      void flushOutbox({
        homework: sendHomeworkDone,
        task: (id, status) => taskData.update(id, { status }),
        isOffline: isOfflineError,
      }).then((sent) => {
        if (sent) void reloadPanelTasks();
      });
    let wasOffline = getOfflineState().offline;
    if (!wasOffline) flush();
    return subscribeOffline(() => {
      const { offline } = getOfflineState();
      if (wasOffline && !offline) flush();
      wasOffline = offline;
    });
  }, [reloadPanelTasks]);

  const applyPanelTask = useCallback((task: Task) => {
    setPanelTasks((list) => {
      const others = (list ?? []).filter((t) => t.id !== task.id);
      return [task, ...others];
    });
  }, []);
  const forgetPanelTask = useCallback((id: string) => {
    setPanelTasks((list) => list?.filter((t) => t.id !== id));
  }, []);
  const forgetRevision = useCallback((planId: string) => {
    setRevisionPlans((list) => list.filter((p) => p.id !== planId));
    setPanelTasks((list) => list?.filter((t) => t.planId !== planId));
  }, []);
  const applyRevision = useCallback(({ plan, tasks, removals }: RevisionResult) => {
    setRevisionRemovals(removals);
    if (!plan) return;
    setRevisionPlans((list) => [...list.filter((p) => p.id !== plan.id), plan]);
    setPanelTasks((list) => [...tasks, ...(list ?? []).filter((t) => t.planId !== plan.id)]);
  }, []);

  const sendRevision = useCallback(
    async (planId: string) => {
      const result = await taskData.sendRevision(planId);
      applyRevision(result);
      return result.calendarError;
    },
    [applyRevision],
  );

  const keepRevision = useCallback(async (planId: string, change: ExamChange) => {
    const plan = await taskData.keepRevision(planId, change.key);
    setRevisionPlans((list) => list.map((p) => (p.id === plan.id ? plan : p)));
  }, []);

  useEffect(() => setIsLoggedIn(edReady), [edReady]);

  const isMobileLayout = useMediaQuery(`(max-width: ${BREAKPOINT_MOBILE}px)`);
  const isTabletLayout = useMediaQuery(`(max-width: ${BREAKPOINT_TABLET}px)`);
  const isStandaloneApp = useMediaQuery('(display-mode: standalone)');

  // Changement d'élève : les données de l'élève précédent ne sont pas réutilisées.
  useEffect(() => {
    setGrades([]);
    setTimeline([]);
    setSchoolLife([]);
  }, [activeAccount]);

  // Comme `changeUserData` d'EDP : la valeur peut être une fonction de l'ancienne valeur.
  /** Écriture dans le magasin d'un élève donné (chargement commencé avant un changement d'élève). */
  const writeUserData = useCallback((idx: number, key: string, value: unknown) => {
    const accountData = dataRef.current[idx] ?? {};
    const next =
      typeof value === 'function' ? (value as (v: unknown) => unknown)(accountData[key]) : value;
    dataRef.current = { ...dataRef.current, [idx]: { ...accountData, [key]: next } };
    bump();
  }, []);
  const changeUserData = useCallback(
    (key: string, value: unknown) => writeUserData(accountRef.current, key, value),
    [writeUserData],
  );
  /** Magasin École Directe tel quel (sorters d'EDP, chargements). */
  const getRawUserData = useCallback(
    (key: string) => dataRef.current[accountRef.current]?.[key],
    [],
  );

  // Vue lue par les composants d'EDP : devoirs + tâches du panel (mémoïsée sur ses entrées).
  const mergeCache = useRef<{
    ed: unknown;
    tasks: unknown;
    changes: unknown;
    key: string;
    value: EdpHomeworks | undefined;
  } | null>(null);
  const mergedHomeworks = useCallback((): EdpHomeworks | undefined => {
    const ed = getRawUserData('sortedHomeworks') as EdpHomeworks | undefined;
    const tasks = panelTasksRef.current;
    const opts = mergeOptsRef.current;
    const key = `${accountRef.current}|${opts.tz}|${opts.today}|${opts.studentId}|${opts.edExpected}`;
    const cached = mergeCache.current;
    if (
      cached &&
      cached.ed === ed &&
      cached.tasks === tasks &&
      cached.changes === opts.examChanges &&
      cached.key === key
    ) {
      return cached.value;
    }
    const value = mergeTasksIntoHomeworks(ed, tasks, opts);
    mergeCache.current = { ed, tasks, changes: opts.examChanges, key, value };
    return value;
  }, [getRawUserData]);

  const getUserData = useCallback(
    (key: string) => {
      if (key === 'sortedHomeworks') return mergedHomeworks();
      if (key === 'upcomingAssignments') {
        return remapUpcomingAssignments(
          getRawUserData(key) as EdpUpcomingAssignment[] | undefined,
          mergedHomeworks(),
        );
      }
      return getRawUserData(key);
    },
    [getRawUserData, mergedHomeworks],
  );
  /** Écriture par les composants d'EDP : les tâches sont retirées avant de stocker les devoirs. */
  const setUserData = useCallback(
    (key: string, value: unknown) => {
      if (key === 'sortedHomeworks' && value && typeof value === 'object') {
        changeUserData(
          key,
          stripPanelItems(value as EdpHomeworks, getRawUserData(key) as EdpHomeworks | undefined),
        );
        return;
      }
      changeUserData(key, value);
    },
    [changeUserData, getRawUserData],
  );

  const setSetting = useCallback((name: string, value: unknown) => {
    const previous = settingsRef.current[name];
    const next = typeof value === 'function' ? (value as (v: unknown) => unknown)(previous) : value;
    settingsRef.current = { ...settingsRef.current, [name]: next };
    writeStoredSettings(settingsRef.current);
    if (
      [
        'displayTheme',
        'displayMode',
        'displayDensity',
        'isSepiaEnabled',
        'isHighContrastEnabled',
        'isGrayscaleEnabled',
        'lucioleFont',
      ].includes(name)
    ) {
      applyDocumentSettings(settingsRef.current, name === 'displayTheme');
    }
    bump();
  }, []);

  // Thème : réglage initial et suivi du thème du système en mode « auto ».
  useEffect(() => {
    applyDocumentSettings(settingsRef.current);
    const mql = window.matchMedia?.('(prefers-color-scheme: dark)');
    const onChange = () => {
      if (settingsRef.current.displayTheme === 'auto')
        applyDocumentSettings(settingsRef.current, true);
      bump();
    };
    mql?.addEventListener('change', onChange);
    return () => mql?.removeEventListener('change', onChange);
  }, []);

  const gradesStore = useMemo(
    () => createGradesStore(getRawUserData, changeUserData),
    [getRawUserData, changeUserData],
  );
  const sorters = useMemo(
    () => createSorters({ getUserData: getRawUserData, changeUserData, File: EdpFile }),
    [getRawUserData, changeUserData],
  );

  /** Exécute un chargement ; un jeton expiré ouvre la reconnexion École Directe (LoginBottomSheet). */
  const guard = useCallback(
    async <T,>(run: () => Promise<T>): Promise<T | undefined> => {
      try {
        const result = await run();
        setLastError(null);
        return result;
      } catch (err) {
        if (isReauthError(err)) {
          setIsLoggedIn(false);
          onReauthRequired();
        } else {
          console.error(err);
        }
        setLastError(err);
        return undefined;
      }
    },
    [onReauthRequired],
  );

  /** Dernières périodes connues (chargement en direct), pour le repli sur les notes synchronisées. */
  const periodsRef = useRef<EdPeriodInfo[]>([]);

  const fetchUserGrades = useCallback(async () => {
    const idx = accountRef.current;
    let raw: unknown;
    try {
      const live = normalizeLiveGrades(await edData.grades());
      periodsRef.current = periodsOf(live);
      raw = live;
      setLastError(null);
    } catch (err) {
      if (isReauthError(err)) {
        setIsLoggedIn(false);
        onReauthRequired();
        setLastError(err);
        return;
      }
      // École Directe injoignable (relais, panne) : notes enregistrées par la dernière synchronisation.
      const stored = await guard(() => edData.storedGrades());
      if (!stored) return;
      raw = toEdRawWithPeriods(stored, periodsRef.current);
      setLastError(err);
    }
    setGrades((old) => {
      const next = [...old];
      next[idx] = raw;
      return next;
    });
  }, [guard, onReauthRequired]);

  /** Devoirs à venir ; la liste reçue dit aussi si un contrôle a changé (`followExams`). */
  const loadUpcoming = useCallback(async () => {
    const { studentId: student, school: source, today: from } = mergeOptsRef.current;
    const { days, sure } = await edData.homeworkList();
    if (sure && student !== null) {
      const until = source === 'pronote' ? addDays(from, PRONOTE_HOMEWORK_DAYS) : null;
      setUpcoming({ studentId: student, school: source, until, days });
    }
    return days;
  }, []);

  const fetchHomeworks = useCallback(
    async (_controller?: AbortController, date: Date | 'incoming' = 'incoming') => {
      if (date === 'incoming') {
        const days = await guard(loadUpcoming);
        if (days) {
          changeUserData('sortedHomeworks', {
            ...sorters.sortNextHomeworks(days),
            ...((getRawUserData('sortedHomeworks') as object) ?? {}),
          });
        }
        return;
      }
      // Le Notebook d'EDP appelle aussi la fonction sans date sélectionnée (hash vide) : rien à charger.
      const iso =
        date instanceof Date
          ? Number.isNaN(date.getTime())
            ? ''
            : localIsoDate(date)
          : String(date ?? '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return;
      const day = await guard(() => edData.homeworkDay(iso));
      if (day) {
        changeUserData('sortedHomeworks', {
          ...((getRawUserData('sortedHomeworks') as object) ?? {}),
          ...sorters.sortDayHomeworks({ [day.date]: day.matieres }),
        });
      }
    },
    [guard, loadUpcoming, sorters, changeUserData, getRawUserData],
  );

  const fetchHomeworksDone = useCallback(
    async ({
      tasksDone = [],
      tasksNotDone = [],
    }: {
      tasksDone?: number[];
      tasksNotDone?: number[];
    }) => {
      // Panel : ids négatifs = tâches du panel (API tasks), ids positifs = devoirs École Directe.
      const { ed, panel } = routeDone({ tasksDone, tasksNotDone }, panelTasksRef.current);
      if (panel.length > 0) {
        const now = new Date().toISOString();
        setPanelTasks((list) =>
          list?.map((t) => {
            const change = panel.find((p) => p.taskId === t.id);
            return change
              ? { ...t, status: change.status, completedAt: change.status === 'done' ? now : null }
              : t;
          }),
        );
        void Promise.all(panel.map((p) => taskData.setStatus(p.taskId, p.status)))
          .then((updated) =>
            updated.forEach((task) => {
              if (task) applyPanelTask(task);
            }),
          )
          .catch((err) => {
            setTaskError(errorMessage(err));
            void reloadPanelTasks();
          });
      }
      if (ed.tasksDone.length + ed.tasksNotDone.length === 0) return;
      await guard(() => edData.setHomeworkDone(ed.tasksDone, ed.tasksNotDone));
    },
    [guard, applyPanelTask, reloadPanelTasks],
  );

  // Panel : « Planifier » d'un devoir crée au besoin sa tâche dérivée (porteuse du créneau Google).
  const planHomework = useCallback(
    (homework: PlannableHomework) => {
      const id = Number(homework.id);
      if (id < 0) {
        const task = findTaskByNumericId(panelTasksRef.current, id);
        if (task) setTaskAction({ kind: 'plan', task });
        return;
      }
      edData
        .derivedTask(id, { date: homework.day, subject: homework.subject })
        .then((task) => {
          applyPanelTask(task);
          setTaskAction({ kind: 'plan', task });
        })
        .catch((err) => setTaskError(errorMessage(err)));
    },
    [applyPanelTask],
  );

  // Panel : une journée qui ne contient que des tâches n'est pas chargée par le Notebook d'EDP (il
  // regarde le premier élément) ; on charge ici les devoirs École Directe de la journée sélectionnée.
  const location = useLocation();
  const requestedDays = useRef(new Set<string>());
  useEffect(() => {
    const date = location.hash.slice(1).split(';')[0] ?? '';
    if (!isLoggedIn || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    const raw = getRawUserData('sortedHomeworks') as EdpHomeworks | undefined;
    if (!raw || date in raw || requestedDays.current.has(`${activeAccount}:${date}`)) return;
    if (!mergedHomeworks()?.[date]?.length) return;
    requestedDays.current.add(`${activeAccount}:${date}`);
    void fetchHomeworks(undefined, date as unknown as Date);
  });

  const fetchUserTimeline = useCallback(async () => {
    const idx = accountRef.current;
    const events = await guard(() => edData.timeline());
    if (!events) return;
    setTimeline((old) => {
      const next = [...old];
      next[idx] = events;
      return next;
    });
  }, [guard]);

  // Même traitement que `fetchTimetable` d'EDP : les devoirs à venir puis le détail des jours passés de la
  // semaine sont rangés dans `sortedHomeworks`, partagé avec le cahier de texte. Les écritures visent l'élève
  // pour lequel le chargement a commencé.
  const fetchTimetable = useCallback(
    async ({ startDate, endDate }: { startDate: Date; endDate: Date }) => {
      const idx = accountRef.current;
      type HomeworkStore = Record<string, unknown[]>;
      const stored = () => dataRef.current[idx]?.sortedHomeworks as HomeworkStore | undefined;
      const merge = (days: HomeworkStore, keepExisting: boolean) =>
        writeUserData(idx, 'sortedHomeworks', (existing: HomeworkStore | undefined) =>
          keepExisting ? { ...days, ...existing } : { ...existing, ...days },
        );
      try {
        const courses = await edData.courses(startDate, endDate);
        let homeworkByDate = stored() ?? {};
        // Sans la liste des devoirs à venir, rien n'est rangé : le cahier de texte la chargera lui-même.
        let canStore = stored() !== undefined;
        if (!canStore) {
          try {
            const next = sorters.sortNextHomeworks(await loadUpcoming()) as HomeworkStore;
            homeworkByDate = { ...next, ...homeworkByDate };
            merge(next, true);
            canStore = true;
          } catch (err) {
            if (isReauthError(err)) throw err;
          }
        }

        const todayKey = localIsoDate(new Date());
        const pastDates = [
          ...new Set(
            courses
              .map((course) => String(course.start_date ?? '').slice(0, 10))
              .filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= todayKey),
          ),
        ].filter((date) => !hasDetailedHomeworkDay(homeworkByDate[date]));
        const days = await Promise.allSettled(pastDates.map((date) => edData.homeworkDay(date)));
        const reauth = days.find((r) => r.status === 'rejected' && isReauthError(r.reason));
        if (reauth?.status === 'rejected') throw reauth.reason;
        const detailed: HomeworkStore = {};
        days.forEach((result, index) => {
          if (result.status !== 'fulfilled') return;
          Object.assign(
            detailed,
            sorters.sortDayHomeworks({ [pastDates[index]!]: result.value.matieres }),
          );
        });
        if (Object.keys(detailed).length) {
          homeworkByDate = { ...homeworkByDate, ...detailed };
          if (canStore) merge(detailed, false);
        }

        return enrichTimetableWithHomework(courses, homeworkByDate) as Raw[];
      } catch (err) {
        if (isReauthError(err)) {
          setIsLoggedIn(false);
          onReauthRequired();
          throw new DOMException('Session expirée', 'AbortError');
        }
        throw err;
      }
    },
    [onReauthRequired, loadUpcoming, sorters, writeUserData],
  );

  const fetchTimetableCoursework = useCallback(
    async ({ course }: { course: { start: Date } & Raw }) => {
      const idx = accountRef.current;
      try {
        const courseDate = localIsoDate(course.start);
        const storedDay = (dataRef.current[idx]?.sortedHomeworks as Record<string, unknown[]>)?.[
          courseDate
        ];
        if (hasDetailedHomeworkDay(storedDay)) return storedCourseworkForCourse(storedDay, course);
        const day = await edData.homeworkDay(courseDate);
        const detailed = sorters.sortDayHomeworks({ [courseDate]: day.matieres }) as Record<
          string,
          unknown[]
        >;
        // Un jour n'est rangé que si la liste des devoirs à venir l'est déjà (sinon le cahier de texte
        // croirait ses données chargées).
        if (dataRef.current[idx]?.sortedHomeworks !== undefined) {
          writeUserData(
            idx,
            'sortedHomeworks',
            (existing: Record<string, unknown[]> | undefined) => ({ ...existing, ...detailed }),
          );
        }
        return storedCourseworkForCourse(detailed[courseDate]!, course);
      } catch (err) {
        if (isReauthError(err)) {
          setIsLoggedIn(false);
          onReauthRequired();
          throw new DOMException('Session expirée', 'AbortError');
        }
        throw err;
      }
    },
    [onReauthRequired, sorters, writeUserData],
  );

  // --- Messagerie (même mise à jour de `userData` que les fonctions de App.jsx d'EDP) ---

  const fetchMessages = useCallback(
    async (folderId = 0) => {
      const oldFolders = getUserData('messageFolders') as
        { id: number; fetchInitiated: boolean }[] | undefined;
      if (oldFolders && oldFolders.length > 0) {
        const folder = oldFolders.find((f) => f.id === folderId);
        if (folder?.fetchInitiated) return;
        if (folder) {
          folder.fetchInitiated = true;
          changeUserData('messageFolders', oldFolders);
        }
      }
      const types: Record<number, EdMessageFolderType> = {
        [-1]: 'sent',
        [-2]: 'archived',
        [-4]: 'draft',
      };
      const type = types[folderId] ?? 'received';
      const classeur = type === 'received' ? folderId : 0;
      const response = await guard(() => edData.messages(type, classeur));
      if (!response) return;
      let old = (getUserData('sortedMessages') as Raw[][] | Raw[] | undefined) ?? [];
      old = [...(old as Raw[]), sorters.sortMessages(response, type)] as unknown as Raw[];
      const flat = (old as unknown[]).flat() as Raw[];
      const unique = flat.filter((m, i, self) => self.findIndex((o) => o.id === m.id) === i);
      changeUserData('sortedMessages', unique);
      changeUserData('messageFolders', sorters.sortMessageFolders(response, folderId));
    },
    [guard, sorters, changeUserData, getUserData],
  );

  const fetchMessageContent = useCallback(
    async (id: number) => {
      const list = (getUserData('sortedMessages') as Raw[] | undefined) ?? [];
      const target = list.find((m) => m.id === id);
      if (target && target.content !== null && target.content !== undefined) return;
      const mode =
        target && (target.folderId === -1 || target.folderId === -4)
          ? 'expediteur'
          : 'destinataire';
      const message = await guard(() => edData.message(id, mode));
      if (message) sorters.sortMessageContent(message);
    },
    [guard, sorters, getUserData],
  );

  const fetchMessageMarkAsUnread = useCallback(
    async (ids: number[]) => {
      if (ids.length < 1) return;
      await guard(() => edData.markUnread(ids));
    },
    [guard],
  );

  const updateMessages = useCallback(
    (update: (messages: Raw[]) => Raw[]) => {
      const list = ((getUserData('sortedMessages') as Raw[] | undefined) ?? []).slice();
      const next = update(list);
      next.sort((a, b) => new Date(String(b.date)).getTime() - new Date(String(a.date)).getTime());
      changeUserData('sortedMessages', next);
    },
    [getUserData, changeUserData],
  );

  /** Envoi d'un message ; l'erreur est rendue à la fenêtre d'envoi, qui l'affiche. */
  const sendMessage = useCallback(
    async (message: EdSendMessageInput) => {
      try {
        await edData.sendMessage(message);
      } catch (err) {
        if (isReauthError(err)) {
          setIsLoggedIn(false);
          onReauthRequired();
        }
        throw err;
      }
      // « Envoyés » déjà ouvert : le message y est ajouté, en arrière-plan. Sinon, il sera lu à l'ouverture.
      const folders = getUserData('messageFolders') as
        { id: number; fetchInitiated: boolean }[] | undefined;
      if (!folders?.find((f) => f.id === -1)?.fetchInitiated) return;
      void guard(() => edData.messages('sent')).then((response) => {
        if (!response) return;
        const sent = sorters.sortMessages(response, 'sent') as Raw[];
        updateMessages((list) => [
          ...list,
          ...sent.filter((m) => !list.some((known) => known.id === m.id)),
        ]);
      });
    },
    [guard, sorters, getUserData, updateMessages, onReauthRequired],
  );

  const renameFolder = useCallback(
    async (id: number, name: string) => {
      const ok = await guard(() => edData.renameFolder(id, name));
      if (!ok) return;
      const folders = (getUserData('messageFolders') as Raw[] | undefined) ?? [];
      changeUserData(
        'messageFolders',
        folders.map((f) => (f.id === id ? { ...f, name } : f)),
      );
    },
    [guard, getUserData, changeUserData],
  );

  const deleteFolder = useCallback(
    async (id: number) => {
      const ok = await guard(() => edData.deleteFolder(id));
      if (!ok) return undefined;
      const folders = (getUserData('messageFolders') as Raw[] | undefined) ?? [];
      changeUserData(
        'messageFolders',
        folders.filter((f) => f.id !== id),
      );
      return true;
    },
    [guard, getUserData, changeUserData],
  );

  const createFolder = useCallback(
    async (name: string) => {
      const res = await guard(() => edData.createFolder(name));
      if (!res?.folder.id) return undefined;
      const folders = (getUserData('messageFolders') as Raw[] | undefined) ?? [];
      changeUserData('messageFolders', [
        ...folders,
        {
          id: res.folder.id,
          name: res.folder.libelle ?? name,
          fetchInitiated: false,
          fetched: false,
        },
      ]);
      return res.folder.id;
    },
    [guard, getUserData, changeUserData],
  );

  const moveTo = useCallback(
    (ids: number[], folderId: number) =>
      updateMessages((list) =>
        list.map((m) => (ids.includes(m.id as number) ? { ...m, folderId } : m)),
      ),
    [updateMessages],
  );

  const archiveMessage = useCallback(
    async (id: number) => {
      if (!(await guard(() => edData.archive([id])))) return undefined;
      moveTo([id], -2);
      return true;
    },
    [guard, moveTo],
  );
  const unarchiveMessage = useCallback(
    async (id: number) => {
      if (!(await guard(() => edData.unarchive([id])))) return undefined;
      moveTo([id], 0);
      return true;
    },
    [guard, moveTo],
  );
  const moveMessage = useCallback(
    async (ids: number[], folderId: number) => {
      if (!(await guard(() => edData.moveMessages(ids, folderId)))) return undefined;
      moveTo(ids, folderId);
      return true;
    },
    [guard, moveTo],
  );
  const deleteMessage = useCallback(
    async (id: number) => {
      if (!(await guard(() => edData.deleteMessages([id])))) return undefined;
      updateMessages((list) => list.filter((m) => m.id !== id));
      return true;
    },
    [guard, updateMessages],
  );

  // --- Compte : vie scolaire et documents ---

  const fetchSchoolLife = useCallback(async () => {
    const idx = accountRef.current;
    const data = await guard(() => edData.schoolLife());
    if (!data) return;
    setSchoolLife((old) => {
      const next = [...old];
      next[idx] = data;
      return next;
    });
  }, [guard]);

  const fetchAdministrativeDocuments = useCallback(
    async (year: string) => {
      const data = await guard(() => edData.documents(year));
      if (!data) return;
      const format = (docs: Raw[] = []) =>
        docs.map((e) => {
          const [y, m, d] = String(e.date ?? '').split('-');
          return new EdpFile(
            e.id as number,
            String(e.type),
            `${String(e.libelle)}.pdf`,
            undefined,
            {
              date: `${d}/${m}/${y}`,
            },
          );
        });
      changeUserData('administrativeDocuments', {
        administratifs: format(data.administratifs),
        notes: format(data.notes),
        viescolaire: format(data.viescolaire),
        entreprises: format(data.entreprises),
        factures: format(data.factures),
      });
    },
    [guard, changeUserData],
  );

  const useUserData = useCallback(
    (key = '') =>
      key
        ? { set: (value: unknown) => setUserData(key, value), get: () => getUserData(key) }
        : {
            set: (k: unknown, v?: unknown) => setUserData(k as string, v),
            get: (k?: string) =>
              k === undefined ? dataRef.current[accountRef.current] : getUserData(k),
          },
    [setUserData, getUserData],
  );

  const useUserSettings = useCallback(
    (setting = '') => {
      const object = (name: string) => ({
        value: settingsRef.current[name],
        ...(SETTING_META[name] ?? {}),
      });
      if (setting === '') {
        return {
          get: (name?: string) => (name === undefined ? undefined : settingsRef.current[name]),
          set: (name: unknown, value?: unknown) => setSetting(name as string, value),
          object: (name?: string) => object(name ?? ''),
        };
      }
      return {
        get: () => settingsRef.current[setting],
        set: (value: unknown) => setSetting(setting, value),
        object: () => object(setting),
      };
    },
    [setSetting],
  );

  const globalSettings = useMemo(
    () => ({
      // « Rester connecté » d'EDP n'a pas lieu d'être : la session est le cookie du panel.
      keepLoggedIn: { value: false, set: () => undefined },
      shareSettings: { value: true, set: () => undefined },
      isDevChannel: { value: false, set: () => undefined },
    }),
    [],
  );

  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const refreshApp = useCallback(() => {
    dataRef.current = {};
    setGrades([]);
    setTimeline([]);
    setSchoolLife([]);
    refresh();
  }, []);

  const displayTheme = settingsRef.current.displayTheme;
  const value: EdpContextValue = useMemo(
    () => ({
      useUserData,
      enrichTimetableWithHomework: enrichTimetableWithEdHomework,
      useUserSettings,
      refreshApp,
      sortGrades: gradesStore.sortGrades,
      addNewGrade: gradesStore.addNewGrade,
      deleteFakeGrade: gradesStore.deleteFakeGrade,
      toggleSubjectExcluded: gradesStore.toggleSubjectExcluded,
      fetchUserGrades,
      fetchHomeworks,
      fetchHomeworksSequentially: fetchHomeworks,
      fetchHomeworksDone,
      fetchUserTimeline,
      fetchTimetable,
      fetchTimetableCoursework,
      fetchMessages,
      fetchMessageContent,
      fetchMessageMarkAsUnread,
      sendMessage,
      renameFolder,
      deleteFolder,
      createFolder,
      archiveMessage,
      unarchiveMessage,
      moveMessage,
      deleteMessage,
      fetchSchoolLife,
      sortSchoolLife: sorters.sortSchoolLife,
      fetchAdministrativeDocuments,
      promptInstallPWA: () => undefined,
      grades,
      timeline,
      schoolLife,
      activeAccount,
      setActiveAccount: onActiveAccountChange,
      accountsListState: accounts,
      isLoggedIn,
      setIsLoggedIn,
      isMobileLayout,
      isTabletLayout,
      isStandaloneApp,
      isDevChannel: false,
      isFullScreen,
      setIsFullScreen,
      globalSettings,
      actualDisplayTheme: actualTheme(displayTheme),
      currentEDPVersion: '',
      lastError,
      planHomework,
      canPlanHomework: canPlan,
      panelTasks,
      timezone,
      studentId,
      reloadPanelTasks,
      applyPanelTask,
      forgetPanelTask,
      revisionPlans,
      examChanges,
      keepRevision,
      applyRevision,
      forgetRevision,
      revisionRemovals,
      setRevisionRemovals,
      syncRevisions,
      sendRevision,
      taskAction,
      openTaskAction: setTaskAction,
      taskError,
      setTaskError,
      renderPanelTaskFooter: taskRenderers?.panelTaskFooter,
      renderHomeworkFooterExtra: taskRenderers?.homeworkFooterExtra,
      renderGradeEncouragement: encouragementRenderers?.grade,
      renderStreakEncouragement: encouragementRenderers?.streak,
      renderDayEncouragement: encouragementRenderers?.day,
      renderSubjectGoal: subjectGoalRenderer,
    }),
    // `version` : nouvelle valeur à chaque modification des données ou réglages.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      version,
      useUserData,
      useUserSettings,
      refreshApp,
      gradesStore,
      sorters,
      fetchUserGrades,
      fetchHomeworks,
      fetchHomeworksDone,
      fetchUserTimeline,
      fetchTimetable,
      fetchTimetableCoursework,
      fetchMessages,
      fetchMessageContent,
      fetchMessageMarkAsUnread,
      sendMessage,
      renameFolder,
      deleteFolder,
      createFolder,
      archiveMessage,
      unarchiveMessage,
      moveMessage,
      deleteMessage,
      fetchSchoolLife,
      fetchAdministrativeDocuments,
      grades,
      timeline,
      schoolLife,
      activeAccount,
      onActiveAccountChange,
      accounts,
      isLoggedIn,
      isMobileLayout,
      isTabletLayout,
      isStandaloneApp,
      isFullScreen,
      globalSettings,
      displayTheme,
      lastError,
      planHomework,
      canPlan,
      panelTasks,
      timezone,
      studentId,
      reloadPanelTasks,
      applyPanelTask,
      forgetPanelTask,
      revisionPlans,
      examChanges,
      keepRevision,
      applyRevision,
      forgetRevision,
      revisionRemovals,
      syncRevisions,
      sendRevision,
      taskAction,
      taskError,
      taskRenderers,
      encouragementRenderers,
      subjectGoalRenderer,
    ],
  );

  return (
    <EdpStoreContext.Provider value={value}>
      <AppContext.Provider value={value}>{children}</AppContext.Provider>
    </EdpStoreContext.Provider>
  );
}
