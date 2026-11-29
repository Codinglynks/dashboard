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
import { AppContext as EdpAppContext } from '../vendor/edp/App';
import { createGradesStore } from '../vendor/edp/gradesStore';
import { createSorters, mapTimetableCoursework } from '../vendor/edp/sorters';
import { getCurrentSchoolYear } from '../vendor/edp/utils/date';
import { normalizeLiveGrades, periodsOf, toEdRawWithPeriods } from './adapter';
import type { EdPeriodInfo } from './adapter';
import { edData, edDownload, edTimetable, isReauthError, localIsoDate } from './data';
import type { EdMessageFolderType, EdpAccount, Raw } from './data';

// --- Réglages -------------------------------------------------------------------------------------

/** Réglages d'EDP repris (valeurs par défaut de `defaultSettings` d'EDP, sans ceux liés au login direct). */
export const SETTING_DEFAULTS = {
  displayTheme: 'auto',
  displayMode: 'quality',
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
  for (const mode of ['quality', 'balanced', 'performance']) root.classList.remove(mode);
  root.classList.add(String(settings.displayMode ?? 'quality'));
  let filters = '';
  if (settings.isSepiaEnabled) filters += 'sepia(.5) ';
  if (settings.isHighContrastEnabled) filters += 'contrast(1.5) ';
  if (settings.isGrayscaleEnabled) filters += 'grayscale(1) ';
  root.style.filter = filters;
  root.style.setProperty('--font-family', settings.lucioleFont ? 'Luciole, sans-serif' : '');
  if (animate && settings.displayMode === 'quality') {
    root.classList.add('switching-theme');
    window.setTimeout(() => root.classList.remove('switching-theme'), 500);
  }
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
  fetchUserGrades: (controller?: AbortController) => Promise<void>;
  fetchHomeworks: (controller?: AbortController, date?: Date | 'incoming') => Promise<void>;
  fetchHomeworksSequentially: (
    controller?: AbortController,
    date?: Date | 'incoming',
  ) => Promise<void>;
  fetchHomeworksDone: (tasks: { tasksDone?: number[]; tasksNotDone?: number[] }) => Promise<void>;
  fetchUserTimeline: (controller?: AbortController) => Promise<void>;
  fetchTimetable: (args: { startDate: Date; endDate: Date }) => Promise<Raw[]>;
  fetchTimetableCoursework: (args: { course: { start: Date } & Raw }) => Promise<unknown[]>;
  fetchMessages: (folderId?: number) => Promise<void>;
  fetchMessageContent: (id: number) => Promise<void>;
  fetchMessageMarkAsUnread: (ids: number[]) => Promise<void>;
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
  /** Panel : planification d'un devoir École Directe (bouton « Planifier » du cahier de texte). */
  planHomework: (homework: PlannableHomework) => void;
  canPlanHomework: boolean;
  /** Enregistre le gestionnaire de planification (page Cahier de texte) ; null pour le retirer. */
  setPlanHomeworkHandler: (handler: ((homework: PlannableHomework) => void) | null) => void;
}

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
}

export function EdpProvider({
  children,
  accounts,
  activeAccount,
  onActiveAccountChange,
  edReady,
  onReauthRequired,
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
  const [planHandler, setPlanHandler] = useState<((h: PlannableHomework) => void) | null>(null);
  const setPlanHomeworkHandler = useCallback(
    (handler: ((h: PlannableHomework) => void) | null) => setPlanHandler(() => handler),
    [],
  );
  accountRef.current = activeAccount;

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

  const changeUserData = useCallback((key: string, value: unknown) => {
    const idx = accountRef.current;
    dataRef.current = {
      ...dataRef.current,
      [idx]: { ...(dataRef.current[idx] ?? {}), [key]: value },
    };
    bump();
  }, []);
  const getUserData = useCallback((key: string) => dataRef.current[accountRef.current]?.[key], []);

  const setSetting = useCallback((name: string, value: unknown) => {
    const previous = settingsRef.current[name];
    const next = typeof value === 'function' ? (value as (v: unknown) => unknown)(previous) : value;
    settingsRef.current = { ...settingsRef.current, [name]: next };
    writeStoredSettings(settingsRef.current);
    if (
      [
        'displayTheme',
        'displayMode',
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
    () => createGradesStore(getUserData, changeUserData),
    [getUserData, changeUserData],
  );
  const sorters = useMemo(
    () => createSorters({ getUserData, changeUserData, File: EdpFile }),
    [getUserData, changeUserData],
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

  const fetchHomeworks = useCallback(
    async (_controller?: AbortController, date: Date | 'incoming' = 'incoming') => {
      if (date === 'incoming') {
        const days = await guard(() => edData.homeworkList());
        if (days) {
          changeUserData('sortedHomeworks', {
            ...sorters.sortNextHomeworks(days),
            ...((getUserData('sortedHomeworks') as object) ?? {}),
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
          ...((getUserData('sortedHomeworks') as object) ?? {}),
          ...sorters.sortDayHomeworks({ [day.date]: day.matieres }),
        });
      }
    },
    [guard, sorters, changeUserData, getUserData],
  );

  const fetchHomeworksDone = useCallback(
    async ({
      tasksDone = [],
      tasksNotDone = [],
    }: {
      tasksDone?: number[];
      tasksNotDone?: number[];
    }) => {
      if (tasksDone.length + tasksNotDone.length === 0) return;
      await guard(() => edData.setHomeworkDone(tasksDone, tasksNotDone));
    },
    [guard],
  );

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

  const fetchTimetable = useCallback(
    async ({ startDate, endDate }: { startDate: Date; endDate: Date }) => {
      try {
        return await edTimetable(startDate, endDate);
      } catch (err) {
        if (isReauthError(err)) {
          setIsLoggedIn(false);
          onReauthRequired();
          throw new Error(
            'Votre session a expiré. Reconnectez-vous pour actualiser l’emploi du temps.',
          );
        }
        throw err;
      }
    },
    [onReauthRequired],
  );

  const fetchTimetableCoursework = useCallback(
    async ({ course }: { course: { start: Date } & Raw }) => {
      try {
        const day = await edData.homeworkDay(localIsoDate(course.start));
        return mapTimetableCoursework(day.matieres, course, EdpFile) as unknown[];
      } catch (err) {
        if (isReauthError(err)) {
          setIsLoggedIn(false);
          onReauthRequired();
          throw new Error(
            'Votre session a expiré. Reconnectez-vous pour afficher le travail associé.',
          );
        }
        throw err;
      }
    },
    [onReauthRequired],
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
        ? { set: (value: unknown) => changeUserData(key, value), get: () => getUserData(key) }
        : {
            set: (k: unknown, v?: unknown) => changeUserData(k as string, v),
            get: (k?: string) =>
              k === undefined ? dataRef.current[accountRef.current] : getUserData(k),
          },
    [changeUserData, getUserData],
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
      useUserSettings,
      refreshApp,
      sortGrades: gradesStore.sortGrades,
      addNewGrade: gradesStore.addNewGrade,
      deleteFakeGrade: gradesStore.deleteFakeGrade,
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
      planHomework: (h: PlannableHomework) => planHandler?.(h),
      canPlanHomework: planHandler !== null,
      setPlanHomeworkHandler,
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
      planHandler,
    ],
  );

  return (
    <EdpStoreContext.Provider value={value}>
      <AppContext.Provider value={value}>{children}</AppContext.Provider>
    </EdpStoreContext.Provider>
  );
}
