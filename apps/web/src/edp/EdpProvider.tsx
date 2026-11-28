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

/**
 * Fournisseur du contexte « AppContext » attendu par les composants d'Ecole Directe Plus (EDP).
 * Remplace les données et réglages de App.jsx d'EDP par un magasin local au navigateur (pas de
 * stockage serveur). Les notes viennent de notre API (voir adapter.ts).
 */

/** Réglages d'affichage repris d'EDP (valeurs par défaut identiques à utils/settings.js d'EDP). */
const SETTING_DEFAULTS: Record<string, unknown> = {
  displayMode: 'balanced', // quality | balanced | performance
  gradeScale: 20,
  isGradeScaleEnabled: false,
  selectedChart: 0,
  isStreamerModeEnabled: false,
  windowArrangement: false,
  allowWindowsArrangement: false,
  isPartyModeEnabled: false,
  isPeriodEventEnabled: false,
};

const GRADE_SCALE_BOUNDS = { min: 1, max: 100 };
const BREAKPOINT_TABLET = 869; // px, comme WINDOW_WIDTH_BREAKPOINT_TABLET_LAYOUT d'EDP

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

function readTheme(): 'light' | 'dark' {
  const root = document.documentElement;
  if (root.classList.contains('light')) return 'light';
  if (root.classList.contains('dark')) return 'dark';
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

/** Valeurs lues par les composants EDP (mêmes noms que dans App.jsx d'EDP). */
export interface EdpContextValue {
  useUserData: (key?: string) => {
    get: (key?: string) => unknown;
    set: (keyOrValue: unknown, value?: unknown) => void;
  };
  useUserSettings: (setting?: string) => {
    get: (name?: string) => unknown;
    set: (value: unknown) => void;
    object: () => { min: number; max: number };
  };
  sortGrades: (grades: unknown, activeAccount: number) => void;
  addNewGrade: (draft: {
    value: string;
    coef: number;
    scale: number;
    name: string;
    type: string;
    subjectKey: string;
    periodKey: string;
  }) => void;
  deleteFakeGrade: (uuid: string, subjectKey: string, periodKey: string) => void;
  activeAccount: number;
  isLoggedIn: boolean;
  isMobileLayout: boolean;
  isTabletLayout: boolean;
  isStandaloneApp: boolean;
  actualDisplayTheme: 'light' | 'dark';
  globalSettings: Record<string, never>;
  accountsListState: unknown[];
}

const EdpStoreContext = createContext<EdpContextValue | null>(null);
// Le contexte d'EDP est déclaré en JS (createContext(null)) : on le type ici avec la valeur fournie.
const AppContext = EdpAppContext as unknown as Context<EdpContextValue | null>;

export function useEdp(): EdpContextValue {
  const value = useContext(EdpStoreContext);
  if (!value) throw new Error('useEdp doit être utilisé sous <EdpProvider>');
  return value;
}

export function EdpProvider({ children }: { children: ReactNode }) {
  // Données (sortedGrades, activePeriod…) : lues en direct depuis la ref, le rendu est déclenché par `version`.
  const dataRef = useRef<Record<string, unknown>>({});
  const settingsRef = useRef<Record<string, unknown>>({ ...SETTING_DEFAULTS });
  const [version, bump] = useReducer((n: number) => n + 1, 0);

  const isMobileLayout = useMediaQuery('(max-width: 450px)');
  const isTabletLayout = useMediaQuery(`(max-width: ${BREAKPOINT_TABLET}px)`);
  const actualDisplayTheme = readTheme();

  const changeUserData = useCallback((key: string, value: unknown) => {
    dataRef.current = { ...dataRef.current, [key]: value };
    bump();
  }, []);

  const getUserData = useCallback((key: string) => dataRef.current[key], []);

  const setSetting = useCallback((name: string, value: unknown) => {
    settingsRef.current = { ...settingsRef.current, [name]: value };
    bump();
  }, []);

  const store = useMemo(
    () => createGradesStore(getUserData, changeUserData),
    [getUserData, changeUserData],
  );

  const useUserData = useCallback(
    (key = '') =>
      key
        ? {
            set: (value: unknown) => changeUserData(key, value),
            get: () => getUserData(key),
          }
        : {
            set: (k: unknown, v?: unknown) => changeUserData(k as string, v),
            get: (k?: string) => (k === undefined ? dataRef.current : getUserData(k)),
          },
    [changeUserData, getUserData],
  );

  const useUserSettings = useCallback(
    (setting = '') => {
      if (setting === '') {
        return {
          get: (name?: string) => (name === undefined ? undefined : settingsRef.current[name]),
          set: () => undefined,
          object: () => GRADE_SCALE_BOUNDS,
        };
      }
      return {
        get: () => settingsRef.current[setting],
        set: (value: unknown) =>
          setSetting(
            setting,
            typeof value === 'function'
              ? (value as (v: unknown) => unknown)(settingsRef.current[setting])
              : value,
          ),
        object: () => GRADE_SCALE_BOUNDS,
      };
    },
    [setSetting],
  );

  const value: EdpContextValue = useMemo(
    () => ({
      useUserData,
      useUserSettings,
      sortGrades: store.sortGrades,
      addNewGrade: store.addNewGrade,
      deleteFakeGrade: store.deleteFakeGrade,
      activeAccount: 0,
      isLoggedIn: true,
      isMobileLayout,
      isTabletLayout,
      isStandaloneApp: false,
      actualDisplayTheme,
      globalSettings: {},
      accountsListState: [],
    }),
    // `version` : nouvelle valeur à chaque modification des données ou réglages.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      useUserData,
      useUserSettings,
      store,
      isMobileLayout,
      isTabletLayout,
      actualDisplayTheme,
      version,
    ],
  );

  // AppContext d'EDP (lu par les composants repris), avec le même objet de valeurs.
  return (
    <EdpStoreContext.Provider value={value}>
      <AppContext.Provider value={value}>{children}</AppContext.Provider>
    </EdpStoreContext.Provider>
  );
}
