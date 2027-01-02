/**
 * Préchargement pour la consultation hors ligne : quand l'application est ouverte en ligne, les données des
 * pages principales sont demandées en fond (une fois par demi-heure au plus) pour que le service worker les
 * enregistre, même si l'utilisateur n'a pas ouvert ces pages : notes, cahier de textes (jours à venir et
 * semaine en cours), emploi du temps et agenda des semaines proches, vie scolaire, documents, messages.
 *
 * Les requêtes passent par les mêmes fonctions que les pages (data.ts, tasks.ts) : mêmes URL, donc mêmes
 * entrées du cache. Le contenu des messages n'est pas préchargé (l'ouvrir le marque comme lu sur École
 * Directe), ni le corps des mails Gmail (jamais stocké).
 */
import { useEffect } from 'react';
import { api, isOfflineError } from '../../api';
import { edData, localIsoDate } from '../../edp/data';
import { taskData } from '../../edp/tasks';
import { useIntegrations } from '../AppShell';
import { getOfflineState } from './status';
import { warmupCourseRanges, warmupDue, warmupHomeworkDays, warmupWeeks } from './warmupPlan';

const KEY_PREFIX = 'panel:offline:warmup:';
/** Laisse la page courante charger ses propres données d'abord. */
const START_DELAY_MS = 8_000;
/** Pause entre deux requêtes. */
const STEP_DELAY_MS = 250;
/**
 * Pause après une lecture de l'établissement : le préchargement reste sous la limite par compte
 * (apps/api/src/lib/ed-limits.ts) et laisse de la place aux pages ouvertes.
 */
const SCHOOL_DELAY_MS = 3_000;

function readLast(userId: string): number | null {
  try {
    const raw = localStorage.getItem(KEY_PREFIX + userId);
    return raw ? Number(raw) : null;
  } catch {
    return null;
  }
}

function writeLast(userId: string, at: number): void {
  try {
    localStorage.setItem(KEY_PREFIX + userId, String(at));
  } catch {
    /* stockage indisponible : préchargement à chaque ouverture */
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Préchargement en fond, lancé par l’indicateur hors ligne (enveloppe des pages connectées). */
export function useOfflineWarmup(): void {
  const { user, ed, edReady, google } = useIntegrations();
  const studentId = ed?.selectedStudentId ?? null;
  const gmail = Boolean(google?.enabled && google.features.gmail && !google.needsReauth);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    let unmounted = false;

    const run = async () => {
      let stopped = false;
      // Chaque étape est indépendante : une erreur (page indisponible…) n'arrête pas les suivantes, sauf
      // la perte de connexion.
      const step = async <T>(
        load: () => Promise<T>,
        delay = STEP_DELAY_MS,
      ): Promise<T | undefined> => {
        if (stopped || unmounted || getOfflineState().offline) {
          stopped = true;
          return undefined;
        }
        try {
          return await load();
        } catch (err) {
          if (isOfflineError(err)) stopped = true;
          return undefined;
        } finally {
          await wait(delay);
        }
      };

      // Sans service worker actif, rien ne serait enregistré.
      if (!navigator.serviceWorker.controller || getOfflineState().offline) return;
      if (document.visibilityState !== 'visible') return;
      if (!warmupDue(readLast(user.id), Date.now())) return;
      writeLast(user.id, Date.now());
      const today = new Date();

      // Ouverture de l'application : session, configuration et état des intégrations (la toute première
      // visite les a chargés avant que le service worker ne contrôle la page).
      for (const path of [
        '/api/auth/session',
        '/api/auth/config',
        '/api/ecoledirecte/status',
        '/api/pronote/status',
        '/api/google/status',
        '/api/settings',
      ]) {
        await step(() => api.get(path));
      }
      await step(() => api.get('/api/dashboard/today'));
      await step(() => taskData.list());
      await step(() => api.get('/api/account'));
      // Agenda : événements Google et tâches planifiées de chaque semaine.
      for (const monday of warmupWeeks(today)) {
        await step(() => api.get(`/api/dashboard/week?start=${localIsoDate(monday)}`));
      }
      if (gmail) await step(() => api.get('/api/gmail/threads?label=INBOX'));

      const schoolStep = <T>(load: () => Promise<T>) => step(load, SCHOOL_DELAY_MS);
      if (edReady) {
        await schoolStep(() => edData.grades());
        await step(() => edData.storedGrades());
        if (studentId !== null) await step(() => edData.gradeGoals(studentId));
        const upcoming = await schoolStep(() => edData.homeworkList());
        for (const day of warmupHomeworkDays(today, Object.keys(upcoming?.days ?? {}))) {
          await schoolStep(() => edData.homeworkDay(day));
        }
        await schoolStep(() => edData.timeline());
        await schoolStep(() => edData.schoolLife());
        await schoolStep(() => edData.documents());
        await schoolStep(() => edData.messages('received'));
        await schoolStep(() => edData.messages('sent'));
        // En dernier : les créneaux libres, juste après, les trouvent encore récents dans le cache du serveur.
        for (const [start, end] of warmupCourseRanges(today)) {
          await schoolStep(() => edData.courses(start, end));
        }
      }
      // Trajets et créneaux libres, après les cours dont ils dépendent (déjà en cache côté serveur) ; aucun
      // créneau dans le passé.
      for (const monday of warmupWeeks(today)) {
        await step(() => api.get(`/api/dashboard/week/travel?start=${localIsoDate(monday)}`));
      }
      await step(() => api.get('/api/dashboard/today/slots'));
      for (const monday of warmupWeeks(today).slice(1)) {
        await step(() => api.get(`/api/dashboard/week/slots?start=${localIsoDate(monday)}`));
      }
    };

    const timer = window.setTimeout(() => void run(), START_DELAY_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void run();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onVisible);
    return () => {
      unmounted = true;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onVisible);
    };
  }, [user.id, edReady, studentId, gmail]);
}
